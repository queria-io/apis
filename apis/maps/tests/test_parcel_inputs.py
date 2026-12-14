import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb

from parcel_inputs import ADDRESS, COVERAGE, ESTIMATE, GEOMETRY, parcel_sql, selected_parcel_sql
from parcel_sections import partition_parcels


def polygon(west, east, south=35.0, north=35.1):
    return f"POLYGON (({west} {south}, {east} {south}, {east} {north}, {west} {north}, {west} {south}))"


class ParcelInputsTest(unittest.TestCase):
    def setUp(self):
        self.con = duckdb.connect()
        self.addCleanup(self.con.close)
        self.con.execute("LOAD spatial; SET geometry_always_xy = true")
        for name, schema in (
            ("geospatial", "cadastral_maps"), ("estimated_parcels", "cadastral_maps"),
            ("geocoder_coverage", "address"), ("geocoder", "address"),
        ):
            self.con.execute(f"ATTACH ':memory:' AS {name}; CREATE SCHEMA {name}.{schema}")
        for table in (GEOMETRY, ESTIMATE):
            self.con.execute(
                f"CREATE TABLE {table} (city_code VARCHAR, file VARCHAR, parcel_id VARCHAR, geometry GEOMETRY)"
            )
        self.con.execute(f"""CREATE TABLE {COVERAGE} (
            city_code VARCHAR, file VARCHAR, fude_id VARCHAR, land_number VARCHAR, coverage VARCHAR,
            point_source VARCHAR, reason VARCHAR, local_government_code VARCHAR, street_address_id VARCHAR
        )""")
        self.con.execute(f"""CREATE TABLE {ADDRESS} (
            local_government_code VARCHAR, street_address_id VARCHAR, land_number VARCHAR,
            street_address_code VARCHAR, land_id VARCHAR
        )""")

    def add_parcel(self, name, registry, estimated, has_address=True):
        for table, geometries in ((GEOMETRY, registry), (ESTIMATE, estimated)):
            for geometry in geometries:
                self.con.execute(
                    f"INSERT INTO {table} VALUES ('13215', 'file', ?, ST_GeomFromText(?))", [name, geometry]
                )
        # Retain duplicate coverage and address rows, which are observable in the result.
        self.con.execute(f"""INSERT INTO {COVERAGE} VALUES
            ('13215', 'file', ?, ?, 'land_number', 'abr', NULL, '132152', 'aza'),
            ('13215', 'file', ?, ?, 'land_number', 'abr', NULL, '132152', 'aza')
        """, [name] * 4)
        if has_address:
            self.con.execute(f"""INSERT INTO {ADDRESS} VALUES
                ('132152', 'aza', ?, 'ABR', ?),
                ('132152', 'aza', ?, 'ABR', ?)
            """, [name, name, name, name + "-2"])

    def test_selected_rows_match_full_query_with_geometry_precedence_and_duplicates(self):
        inner = polygon(139, 139.1)
        outside = polygon(148, 148.1)  # In the gap between selected cells.
        crossing = polygon(140.62, 140.63)
        self.add_parcel("ordinary", [inner], [])
        self.add_parcel("multiple-matches", [inner, inner, outside, None], [inner, inner, outside, None])
        self.add_parcel("outside-registry", [outside, outside], [inner])
        self.add_parcel("outside-estimate", [inner, inner, outside], [outside])
        self.add_parcel("no-registry", [], [inner], has_address=False)
        self.add_parcel("null-registry", [None, None], [inner])
        self.add_parcel("null-estimate", [inner, outside], [None, None])
        self.add_parcel("empty-estimate", [inner, inner], ["POLYGON EMPTY"])
        self.add_parcel("only-in-padding", [polygon(134.99, 134.995)], [])
        self.add_parcel("crossing", [crossing], [])
        self.add_parcel("crossing-estimate", [outside, outside], [crossing])
        self.add_parcel("third-section", [polygon(152, 152.1)], [])
        self.add_parcel("irrelevant", [outside], [])

        sections = {(56, 25), (57, 25), (59, 25)}
        selected = selected_parcel_sql(self.con, sections)
        self.assertEqual(self.con.execute("""
            SELECT count(*) FROM parcel_registry_hits WHERE parcel_id = 'crossing'
        """).fetchone(), (1,))
        self.assertEqual(self.con.execute("""
            SELECT count(*) FROM parcel_registry_hits WHERE parcel_id = 'irrelevant'
        """).fetchone(), (0,))
        with TemporaryDirectory() as tmp:
            for name, sql in (("full", parcel_sql()), ("selected", selected)):
                folder = Path(tmp) / name
                partition_parcels(self.con, sql, folder, sections)
                self.con.execute(f"""
                    CREATE TEMP TABLE {name}_rows AS
                    SELECT * EXCLUDE (geometry), ST_AsWKB(geometry) AS geometry
                    FROM read_parquet(?, hive_partitioning = true)
                """, [str(folder / "section_x=*/section_y=*/*.parquet")])
            self.assertEqual(self.con.execute("SELECT count(*) FROM selected_rows").fetchone(), (102,))
            for left, right in (("full", "selected"), ("selected", "full")):
                self.assertEqual(self.con.execute(
                    f"SELECT * FROM {left}_rows EXCEPT ALL SELECT * FROM {right}_rows"
                ).fetchall(), [])

    def test_selected_region_without_candidates_is_empty(self):
        self.add_parcel("elsewhere", [polygon(148, 148.1)], [])
        selected = selected_parcel_sql(self.con, {(56, 25)})
        self.assertEqual(self.con.execute(f"SELECT count(*) FROM ({selected})").fetchone(), (0,))

    def test_filter_keeps_geometry_clamped_to_the_polar_edge(self):
        self.add_parcel("north", [polygon(10, 10.1, 87, 87.1)], [])
        selected = selected_parcel_sql(self.con, {(33, 0)})
        self.assertEqual(self.con.execute(f"SELECT count(*) FROM ({selected})").fetchone(), (4,))


if __name__ == "__main__":
    unittest.main()
