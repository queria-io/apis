"""Build disjoint parcel PMTiles archives and a PMTiles index for their immutable URLs."""

import gzip
import hashlib
import json
import logging
import math
import re
import shutil
import sqlite3
import subprocess
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

SECTION_ZOOM = 6
PARCEL_ZOOM = 14
SECTION_GRID = 1 << SECTION_ZOOM
TILES_PER_SECTION = 1 << (PARCEL_ZOOM - SECTION_ZOOM)
# Read one z14 tile beyond each section, which is wider than the tile buffer.
PADDING = 1 / TILES_PER_SECTION
MERCATOR_MAX_LAT = math.degrees(math.atan(math.sinh(math.pi)))
TIPPECANOE_NO_DATA = 110

logger = logging.getLogger("maps")


def parse_sections(value: str) -> set[tuple[int, int]]:
    sections = set()
    for section in value.split():
        match = re.fullmatch(r"6/(0|[1-9][0-9]?)/(0|[1-9][0-9]?)", section)
        if not match or any(int(axis) >= SECTION_GRID for axis in match.groups()):
            raise ValueError(f"Invalid MAPS_SECTIONS entry: {section!r}; expected 6/x/y with x and y in [0, 63]")
        sections.add(tuple(map(int, match.groups())))
    return sections


def section_bounds(x: int, y: int) -> tuple[float, float, float, float]:
    def lon(column: float) -> float:
        return 360 * column / SECTION_GRID - 180

    def lat(row: float) -> float:
        return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * row / SECTION_GRID))))

    return lon(x), lat(y + 1), lon(x + 1), lat(y)


def partition_parcels(con, sql: str, path: Path, selected: set[tuple[int, int]]) -> None:
    """Stage each feature only in the padded sections touched by its bounds."""
    def col(lon: str) -> str:
        return f"({lon} + 180) * {SECTION_GRID} / 360"

    def row(lat: str) -> str:
        radians = f"radians(greatest(-{MERCATOR_MAX_LAT}, least({MERCATOR_MAX_LAT}, {lat})))"
        return f"(1 - asinh(tan({radians})) / pi()) * {SECTION_GRID} / 2"

    def axis_range(lower: str, upper: str) -> str:
        def clamp(axis: str) -> str:
            return f"least({SECTION_GRID - 1}, greatest(0, floor({axis})))::BIGINT"

        return f"range({clamp(f'{lower} - {PADDING}')}, {clamp(f'{upper} + {PADDING}')} + 1)"

    where_selected = ""
    if selected:
        keys = ", ".join(str((x, y)) for x, y in sorted(selected))
        where_selected = f"WHERE (section_x, section_y) IN ({keys})"

    # Expand one axis at a time to get every pair; SELECT-level unnest zips its inputs.
    con.execute(f"""
        COPY (
            SELECT * FROM (
                SELECT *, unnest({axis_range(row('ST_YMax(geometry)'), row('ST_YMin(geometry)'))}) AS section_y
                FROM (
                    SELECT *, unnest({axis_range(col('ST_XMin(geometry)'), col('ST_XMax(geometry)'))}) AS section_x
                    FROM ({sql})
                    WHERE geometry IS NOT NULL AND NOT ST_IsEmpty(geometry)
                )
            ) {where_selected}
        ) TO ? (FORMAT PARQUET, COMPRESSION ZSTD, PARTITION_BY (section_x, section_y))
    """, [str(path)])


def summarize_input(con, parquet: str, bounds: tuple[float, ...], flags: list[str]) -> dict:
    # A sorted stream of per-feature SHA-256 hashes is independent of upstream row order,
    # preserves duplicate features, and avoids holding the entire section in memory.
    features, west, south, east, north = con.execute("""
        SELECT count(*), min(ST_XMin(geometry)), min(ST_YMin(geometry)), max(ST_XMax(geometry)), max(ST_YMax(geometry))
        FROM read_parquet(?, hive_partitioning = false)
    """, [parquet]).fetchone()
    digest = hashlib.sha256(json.dumps(flags).encode())
    reader = con.execute("""
        SELECT sha256(to_json(struct_pack(
            id := id, land_number := land_number, estimated := estimated, coverage := coverage,
            point_source := point_source, reason := reason, wkb := hex(ST_AsWKB(geometry))
        ))) AS digest
        FROM read_parquet(?, hive_partitioning = false)
        ORDER BY digest
    """, [parquet])
    while batch := reader.fetchmany(8192):
        for (value,) in batch:
            digest.update(bytes.fromhex(value))
    return {
        "sha256": digest.hexdigest(),
        "features": features,
        "bounds": [max(west, bounds[0]), max(south, bounds[1]), min(east, bounds[2]), min(north, bounds[3])],
    }


def build_section(con, parquet: str, x: int, y: int, work: Path, flags: list[str]) -> Path | None:
    fgb = work / "parcel.fgb"
    mbtiles = work / "parcel.mbtiles"
    out = work / "parcel.pmtiles"
    con.execute("""
        COPY (
            SELECT * FROM read_parquet(?, hive_partitioning = false) ORDER BY ALL
        ) TO ? (FORMAT GDAL, DRIVER 'FlatGeobuf', SRS 'EPSG:4326', GEOMETRY_TYPE 'MULTIPOLYGON',
                LAYER_CREATION_OPTIONS ('SPATIAL_INDEX=NO'))
    """, [parquet, str(fgb)])
    command = ["tippecanoe", f"--temporary-directory={work.resolve()}", *flags, "-o", mbtiles.name, fgb.name]
    result = subprocess.run(command, cwd=work)
    if result.returncode == TIPPECANOE_NO_DATA:
        return None
    result.check_returncode()
    fgb.unlink()

    # Keep the padded geometry in Tippecanoe's tile buffers. Only discard tiles whose
    # z6 ancestor is another section. MBTiles rows count from the south.
    left = x * TILES_PER_SECTION
    bottom = (SECTION_GRID - 1 - y) * TILES_PER_SECTION
    with closing(sqlite3.connect(mbtiles, autocommit=False)) as db, db:
        db.execute(
            "DELETE FROM map WHERE tile_column < ? OR tile_column >= ? OR tile_row < ? OR tile_row >= ?",
            (left, left + TILES_PER_SECTION, bottom, bottom + TILES_PER_SECTION),
        )
        # Drop the recorded command line, which contains the scratch directory.
        db.execute("DELETE FROM metadata WHERE name = 'generator_options'")
        if not db.execute("SELECT 1 FROM map LIMIT 1").fetchone():
            return None
    subprocess.run(["pmtiles", "convert", str(mbtiles), str(out)], check=True)
    return out


def make_index(work: Path, sections: list[dict], attribution: str) -> Path:
    """Write the z6 section map into metadata of an ordinary, independently readable PMTiles."""
    extents = [json.loads(row["input_summary"])["bounds"] for row in sections]
    bounds = [
        min(b[0] for b in extents), min(b[1] for b in extents), max(b[2] for b in extents), max(b[3] for b in extents),
    ] if extents else [0, 0, 0, 0]
    west, south, east, north = bounds
    metadata = {
        "bounds": bounds,
        "attribution": attribution,
        "sections": {row["section"]: row["sha256"] for row in sections},
        "vector_layers": [{
            "id": "parcel",
            "minzoom": PARCEL_ZOOM,
            "maxzoom": PARCEL_ZOOM,
            "fields": {
                "id": "String", "land_number": "String", "estimated": "Boolean", "coverage": "String",
                "point_source": "String", "reason": "String",
            },
        }],
    }
    mbtiles = work / "index.mbtiles"
    out = work / "index.pmtiles"
    with closing(sqlite3.connect(mbtiles, autocommit=False)) as db, db:
        db.execute("CREATE TABLE metadata (name TEXT, value TEXT)")
        db.execute("CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)")
        db.executemany("INSERT INTO metadata VALUES (?, ?)", {
            "name": "parcel",
            "format": "pbf",
            "minzoom": str(PARCEL_ZOOM),
            "maxzoom": str(PARCEL_ZOOM),
            "bounds": ",".join(map(str, bounds)),
            "center": f"{(west + east) / 2},{(south + north) / 2},{PARCEL_ZOOM}",
            "json": json.dumps(metadata, sort_keys=True, separators=(",", ":")),
        }.items())
        # An empty MVT keeps the archive valid for PMTiles tools that require at least
        # one directory entry. The worker resolves z14 using metadata.sections.
        db.execute("INSERT INTO tiles VALUES (?, 0, ?, ?)", (PARCEL_ZOOM, 2 ** PARCEL_ZOOM - 1, gzip.compress(b"", mtime=0)))
    subprocess.run(["pmtiles", "convert", str(mbtiles), str(out)], check=True)
    # convert maps the MBTiles bounds to the header. Keep them in the JSON metadata too.
    metadata_path = work / "index.json"
    metadata_path.write_text(json.dumps(metadata, sort_keys=True, separators=(",", ":")))
    subprocess.run(["pmtiles", "edit", str(out), f"--metadata={metadata_path}"], check=True)
    return out


def build_sections(con, sql: str, work: Path, published: dict[str, dict], selected: set[tuple[int, int]],
                   flags: list[str], store) -> list[dict]:
    tileset_tool = subprocess.check_output(["tippecanoe", "--version"], text=True, stderr=subprocess.STDOUT).strip()
    # Rebuild even for identical feature rows if the encoding recipe changes.
    recipe = [Path(__file__).read_text(), con.execute("SELECT version()").fetchone()[0], tileset_tool, *flags]
    rows = dict(published) if selected else {}
    for x, y in selected:
        rows.pop(f"{SECTION_ZOOM}/{x}/{y}", None)
    partitions = work / "parquet"
    partition_parcels(con, sql, partitions, selected)
    for partition in sorted(partitions.glob("section_x=*/section_y=*")):
        x = int(partition.parent.name.removeprefix("section_x="))
        y = int(partition.name.removeprefix("section_y="))
        section = f"{SECTION_ZOOM}/{x}/{y}"
        parquet = str(partition / "*.parquet")
        summary = summarize_input(con, parquet, section_bounds(x, y), recipe)
        previous = published.get(section)
        if previous and not selected and json.loads(previous["input_summary"]) == summary:
            logger.info("parcel: %s (%s features), keeping published archive", section, summary["features"])
            rows[section] = previous
        else:
            logger.info("parcel: %s (%s features), generating archive", section, summary["features"])
            with TemporaryDirectory(prefix="section-", dir=work) as tmp:
                out = build_section(con, parquet, x, y, Path(tmp), flags)
                if out is not None:
                    rows[section] = store("parcel", out, {
                        "section": section, "input_summary": json.dumps(summary, sort_keys=True),
                    })
        shutil.rmtree(partition)
    return [rows[key] for key in sorted(rows)]
