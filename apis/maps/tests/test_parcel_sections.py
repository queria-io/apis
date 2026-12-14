import gzip
import json
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import duckdb

import main
from parcel_sections import build_section, build_sections, make_index, parse_sections


class ParcelSectionsTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name)
        self.con = duckdb.connect()
        self.addCleanup(self.con.close)
        self.con.execute("LOAD spatial; SET geometry_always_xy = true")
        self.addCleanup(patch.stopall)
        patch.object(main, "DATA", self.work).start()
        (self.work / "assets").mkdir()

        # A parcel crossing the section boundary at longitude 0 (latitude just north of the equator).
        self.sql = """SELECT 'boundary-parcel' AS id, '1' AS land_number, false AS estimated,
            'address_br' AS coverage, 'abr' AS point_source, NULL::VARCHAR AS reason,
            ST_GeomFromText('MULTIPOLYGON (((-0.001 0.099, 0.001 0.099, 0.001 0.101,
                                             -0.001 0.101, -0.001 0.099)))') AS geometry"""

    def build(self, name, published=None, selected=None, sql=None):
        work = self.work / name
        work.mkdir()
        rows = build_sections(self.con, sql or self.sql, work, published or {}, selected or set(),
                              main.PARCEL_FLAGS, main.store)
        return {row["section"]: row for row in rows}

    def tile(self, section, x):
        file = self.work / "assets" / section["sha256"]
        tile = subprocess.run(["pmtiles", "tile", str(file), "14", str(x), "8187"], capture_output=True)
        if not tile.stdout and b"not found" in tile.stderr.lower():
            return b""
        tile.check_returncode()
        return gzip.decompress(tile.stdout) if tile.stdout.startswith(b"\x1f\x8b") else tile.stdout

    def test_crossing_geometry_is_present_in_both_sections_and_tiles_are_disjoint(self):
        rows = self.build("first")
        self.assertEqual(set(rows), {"6/31/31", "6/32/31"})
        west, east = rows["6/31/31"], rows["6/32/31"]
        self.assertIn(b"boundary-parcel", self.tile(west, 8191))
        self.assertIn(b"boundary-parcel", self.tile(east, 8192))
        self.assertEqual(self.tile(west, 8192), b"")
        self.assertEqual(self.tile(east, 8191), b"")
        self.assertEqual(json.loads(west["input_summary"])["features"], 1)

        index = make_index(self.work, list(rows.values()), main.PARCEL_ATTRIBUTION)
        subprocess.run(["pmtiles", "verify", str(index)], check=True, capture_output=True)
        metadata = json.loads(subprocess.check_output(["pmtiles", "show", str(index), "--metadata"]))
        self.assertEqual(metadata["sections"], {name: row["sha256"] for name, row in rows.items()})
        self.assertEqual(metadata["attribution"], main.PARCEL_ATTRIBUTION)
        self.assertEqual(metadata["bounds"], [-0.001, 0.099, 0.001, 0.101])
        self.assertEqual(metadata["vector_layers"][0]["id"], "parcel")

    def test_reuses_unchanged_section_and_forces_only_requested_section(self):
        published = self.build("first")
        with patch("parcel_sections.build_section") as build:
            self.assertEqual(self.build("reuse", published=published), published)
            build.assert_not_called()
        with patch("parcel_sections.build_section", wraps=build_section) as build:
            forced = self.build("force", published, selected={(32, 31)})
            build.assert_called_once()
        self.assertEqual(forced, published)

        changed_sql = self.sql.replace("address_br", "municipal")
        changed = self.build("change", published, selected={(32, 31)}, sql=changed_sql)
        self.assertEqual(changed["6/31/31"], published["6/31/31"])
        self.assertNotEqual(changed["6/32/31"]["sha256"], published["6/32/31"]["sha256"])
        original_work = self.work / "original-index"
        original_work.mkdir()
        changed_work = self.work / "changed-index"
        changed_work.mkdir()
        original_index = make_index(original_work, list(published.values()), main.PARCEL_ATTRIBUTION)
        changed_index = make_index(changed_work, list(changed.values()), main.PARCEL_ATTRIBUTION)
        self.assertNotEqual(main.sha256(original_index), main.sha256(changed_index))

    def test_section_selection_is_canonical(self):
        self.assertEqual(parse_sections("6/56/25 6/56/25"), {(56, 25)})
        for invalid in ("14/56/25", "6/64/25", "6/56/-1", "6/056/25"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                parse_sections(invalid)


if __name__ == "__main__":
    unittest.main()
