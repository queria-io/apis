# テストのデータ (test/fixture/) を作る。uv run --with duckdb python test/make-fixture.py
# 本番の queria/edinet と同じく、会社ごとの表は edinet_code の順に並べ、行グループを小さく書く (本番は 2,048 行、ここは 64 行)。
# 会社は 300 社 (E00001〜E00300) で、行グループの最小・最大で絞って読むことを試せるようにする
import json
from pathlib import Path

import duckdb

OUT = Path(__file__).parent / "fixture"
TABLES = [
    "company_financials",
    "company_financials_semiannual",
    "company_metrics",
    "company_segments",
    "company_sga_expenses",
    "company_major_shareholders",
    "company_cross_shareholdings",
    "company_facilities",
    "company_main_customers",
    "company_financial_checks",
]

con = duckdb.connect()
con.execute("""
create table companies as
select
    printf('E%05d', i) as edinet_code,
    '内国法人・組合' as submitter_type,
    case when i = 2 then '非上場' else '上場' end as listing_status,
    true as is_consolidated,
    (i * 1000000)::bigint as capital,
    '3月31日' as fiscal_year_end,
    printf('テスト%d株式会社', i) as filer_name,
    null::varchar as filer_name_en,
    null::varchar as filer_name_kana,
    '東京都千代田区' as address,
    case when i % 2 = 0 then '情報・通信業' else '小売業' end as industry,
    case when i = 2 then null else printf('%04d0', 1000 + i) end as securities_code,
    printf('%013d', 1000000000000 + i) as legal_entity_number
from range(1, 301) t(i)
order by edinet_code
""")
# 同じ法人番号で 2 つの EDINET コード (E00300 は上場廃止したあとの旧コードとして非上場にする)
con.execute("""
insert into companies select 'E00301', '内国法人・組合', '非上場', true, 1, '3月31日', 'テスト300株式会社 (旧)',
    null, null, '東京都千代田区', '小売業', null, printf('%013d', 1000000000300)
""")
for t in TABLES:
    con.execute(f"""
    create table {t} as
    select
        c.edinet_code, c.securities_code, c.legal_entity_number, c.filer_name,
        y as fiscal_year,
        make_date(y + 1, 3, 31) as period_end,
        (c.capital * y)::bigint as revenue,
        0.1 + y / 100000 as operating_margin
    from companies as c, range(2022, 2025) t(y)
    where c.edinet_code <> 'E00301'
    order by edinet_code, period_end
    """)
con.execute("""
create table industry_benchmarks as
select industry, y as fiscal_year, metric, 100 as companies, 0.05 as p25, 0.1 as median, 0.2 as p75
from (values ('情報・通信業'), ('小売業')) i(industry), range(2022, 2025) t(y), (values ('roe'), ('operating_margin')) m(metric)
""")

manifest = {"version": "edinet-20261213-fixture", "tables": {}}
for t in ["companies", "industry_benchmarks", *TABLES]:
    path = OUT / "filings" / t / "a.parquet"
    path.parent.mkdir(parents=True, exist_ok=True)
    con.execute(f"copy {t} to '{path}' (format parquet, row_group_size 64, compression zstd)")
    manifest["tables"][f"filings.{t}"] = [f"filings/{t}/a.parquet"]
(OUT / "edinet.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
