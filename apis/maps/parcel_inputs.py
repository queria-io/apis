"""Read the source rows needed to rebuild selected parcel sections."""

import logging
from sys import float_info

from parcel_sections import PADDING, SECTION_GRID, section_bounds

COVERAGE = "geocoder_coverage.address.parcel_coverages"
GEOMETRY = "geospatial.cadastral_maps.parcels"
ESTIMATE = "estimated_parcels.cadastral_maps.parcels"
ADDRESS = "geocoder.address.parcels"

KEY = "city_code, file, parcel_id"
VECTOR_BOUNDS_EPSILON = 1e-8
logger = logging.getLogger("maps")


def parcel_sql(coverage=COVERAGE, geometry=GEOMETRY, estimate=ESTIMATE, address=ADDRESS) -> str:
    # Use estimated geometry first, as non-NULL estimates override the registry geometry.
    # A parcel may have no Address Base Registry ID.
    return f"""SELECT p.street_address_code || p.land_id AS id, c.land_number, e.geometry IS NOT NULL AS estimated,
        c.coverage, c.point_source, c.reason,
        ST_Force2D(ST_Multi(ST_CollectionExtract(coalesce(e.geometry, g.geometry), 3))) AS geometry
    FROM {coverage} c
    LEFT JOIN {geometry} g ON g.city_code = c.city_code AND g.file = c.file AND g.parcel_id = c.fude_id
    LEFT JOIN {estimate} e ON e.city_code = c.city_code AND e.file = c.file AND e.parcel_id = c.fude_id
    LEFT JOIN {address} p ON p.local_government_code = c.local_government_code
        AND p.street_address_id = c.street_address_id AND p.land_number = c.land_number
    WHERE coalesce(e.geometry, g.geometry) IS NOT NULL"""


def section_filter(sections: set[tuple[int, int]]) -> str:
    envelopes = []
    for x, y in sorted(sections):
        west, _, _, north = section_bounds(x - PADDING, y - PADDING)
        _, south, east, _ = section_bounds(x + PADDING, y + PADDING)
        # Widen for the inverse Mercator rounding. The partitioner clamps the
        # edge of the world, so retain out-of-range coordinates on those edges.
        envelopes.append((
            -float_info.max if x == 0 else west - VECTOR_BOUNDS_EPSILON,
            -float_info.max if y == SECTION_GRID - 1 else south - VECTOR_BOUNDS_EPSILON,
            float_info.max if x == SECTION_GRID - 1 else east + VECTOR_BOUNDS_EPSILON,
            float_info.max if y == 0 else north + VECTOR_BOUNDS_EPSILON,
        ))

    def intersects(bounds):
        return f"ST_Intersects_Extent(geometry, ST_MakeEnvelope{bounds})"

    if len(envelopes) == 1:
        return intersects(envelopes[0])
    combined = (
        min(b[0] for b in envelopes), min(b[1] for b in envelopes),
        max(b[2] for b in envelopes), max(b[3] for b in envelopes),
    )
    # DuckLake can prune files with the combined extent. OR then rejects gaps
    # between the selections and retains each source row at most once.
    any_section = " OR ".join(intersects(bounds) for bounds in envelopes)
    return f"{intersects(combined)} AND ({any_section})"


def quoted_list(values: list[str]) -> str:
    return "(" + ", ".join("'" + value.replace("'", "''") + "'" for value in values) + ")"


def selected_parcel_sql(con, sections: set[tuple[int, int]]) -> str:
    """Push the padded section extents to the spatial scans before joining parcel attributes."""
    intersects = section_filter(sections)
    con.execute(f"CREATE TEMP TABLE parcel_estimates AS SELECT {KEY}, geometry FROM {ESTIMATE}")
    con.execute(f"CREATE TEMP TABLE parcel_estimate_hits AS SELECT DISTINCT {KEY} FROM parcel_estimates WHERE {intersects}")
    logger.info("parcel: reading registry geometry for %d selected sections", len(sections))
    con.execute(f"CREATE TEMP TABLE parcel_registry_hits AS SELECT {KEY}, geometry FROM {GEOMETRY} WHERE {intersects}")
    con.execute(f"""
        CREATE TEMP TABLE parcel_keys AS
        SELECT {KEY} FROM parcel_registry_hits
        UNION SELECT {KEY} FROM parcel_estimate_hits
    """)
    cities = [row[0] for row in con.execute("""
        SELECT DISTINCT city_code FROM parcel_keys WHERE city_code IS NOT NULL
    """).fetchall()]
    if not cities:
        return parcel_sql() + " AND FALSE"

    # An in-range estimate can win over every registry row for the same key.
    # Count omitted registry rows for those keys and restore their multiplicity.
    # NULL placeholders suffice: any visible geometry on these rows comes from
    # the estimate. The full estimates retain out-of-range/empty overrides too.
    estimate_cities = [row[0] for row in con.execute("""
        SELECT DISTINCT city_code FROM parcel_estimate_hits WHERE city_code IS NOT NULL
    """).fetchall()]
    registry = "parcel_registry_hits"
    if estimate_cities:
        con.execute(f"""
            CREATE TEMP TABLE parcel_registry_other_counts AS
            WITH physical AS (
                SELECT {KEY}, count(*) AS size
                FROM {GEOMETRY} INNER JOIN parcel_estimate_hits USING ({KEY})
                WHERE city_code IN {quoted_list(estimate_cities)}
                GROUP BY {KEY}
            ), hits AS (
                SELECT {KEY}, count(*) AS size
                FROM parcel_registry_hits INNER JOIN parcel_estimate_hits USING ({KEY})
                GROUP BY {KEY}
            )
            SELECT {KEY}, physical.size - coalesce(hits.size, 0) AS missing
            FROM physical LEFT JOIN hits USING ({KEY})
        """)
        registry = "parcel_registry"
        con.execute(f"""
            CREATE TEMP VIEW {registry} AS
            SELECT * FROM parcel_registry_hits
            UNION ALL
            SELECT {KEY}, NULL::GEOMETRY AS geometry
            FROM parcel_registry_other_counts, LATERAL range(missing)
        """)

    logger.info("parcel: joining coverage attributes for selected sections")
    con.execute(f"""
        CREATE TEMP TABLE parcel_coverages AS
        SELECT c.city_code, c.file, c.fude_id, c.land_number, c.coverage, c.point_source, c.reason,
               c.local_government_code, c.street_address_id
        FROM {COVERAGE} c SEMI JOIN parcel_keys k
            ON k.city_code = c.city_code AND k.file = c.file AND k.parcel_id = c.fude_id
        WHERE c.city_code IN {quoted_list(cities)}
    """)
    local_governments = [row[0] for row in con.execute("""
        SELECT DISTINCT local_government_code FROM parcel_coverages WHERE local_government_code IS NOT NULL
    """).fetchall()]
    address_filter = f"local_government_code IN {quoted_list(local_governments)}" if local_governments else "FALSE"
    con.execute(f"""
        CREATE TEMP TABLE parcel_addresses AS
        SELECT local_government_code, street_address_id, land_number, street_address_code, land_id
        FROM {ADDRESS} WHERE {address_filter}
    """)
    return parcel_sql("parcel_coverages", registry, "parcel_estimates", "parcel_addresses")
