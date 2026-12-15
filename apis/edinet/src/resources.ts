// 会社ごとの表と、それを返すパス。表の列・並び・行グループは queria-io/dataset-edinet が決める (dbt_project.yml と
// 各モデルの末尾の order by)。API は行を選んで返すだけで、値を計算しない (DESIGN.md)

/** 会社ごとの表。パス (/v1/companies/{id}/<path>) → FDL の表 (スキーマ.表) と説明 */
export const COMPANY_TABLES = {
  financials: {
    table: "filings.company_financials",
    title: "財務 (年度)",
    description:
      "有価証券報告書の損益計算書・貸借対照表・キャッシュ・フロー計算書の主な項目と指標。1 決算期 1 行。金額は円",
  },
  "semiannual-financials": {
    table: "filings.company_financials_semiannual",
    title: "財務 (半期)",
    description: "半期報告書の財務の主な項目。1 中間期 1 行。金額は円",
  },
  metrics: {
    table: "filings.company_metrics",
    title: "財務の指標",
    description: "利益率・ROE・ROA・自己資本比率・成長率・業種の中の順位などの指標。1 決算期 1 行",
  },
  segments: {
    table: "filings.company_segments",
    title: "セグメント情報",
    description: "報告セグメントごとの売上高・利益・資産など。1 決算期 1 セグメント 1 行",
  },
  "sga-expenses": {
    table: "filings.company_sga_expenses",
    title: "販売費及び一般管理費の内訳",
    description: "販売費及び一般管理費の科目ごとの金額。1 決算期 1 科目 1 行",
  },
  "major-shareholders": {
    table: "filings.company_major_shareholders",
    title: "大株主",
    description: "有報の「大株主の状況」の株主ごとの持株数と持株比率。1 決算期 1 株主 1 行",
  },
  "cross-shareholdings": {
    table: "filings.company_cross_shareholdings",
    title: "政策保有株式",
    description:
      "有報の「株式の保有状況」の銘柄ごとの株式数と貸借対照表計上額。1 決算期 1 銘柄 1 行",
  },
  facilities: {
    table: "filings.company_facilities",
    title: "主要な設備",
    description:
      "有報の「主要な設備の状況」の事業所・設備ごとの帳簿価額と従業員数。1 決算期 1 行ずつ",
  },
  "main-customers": {
    table: "filings.company_main_customers",
    title: "主要な顧客",
    description: "有報に載った主要な顧客ごとの売上高。1 決算期 1 顧客 1 行",
  },
  "financial-checks": {
    table: "filings.company_financial_checks",
    title: "財務の値の検算",
    description:
      "財務の値どうしの関係 (資産 = 負債 + 純資産 など) が合わなかった項目。合っている決算期の行は無い",
  },
} as const;

export type CompanyPath = keyof typeof COMPANY_TABLES;

export const COMPANY_PATHS = Object.keys(COMPANY_TABLES) as CompanyPath[];

export const COMPANIES_TABLE = "filings.companies";
export const BENCHMARKS_TABLE = "filings.industry_benchmarks";

/** 会社の表の行から外す列。会社は応答の company に 1 回だけ書く */
export const COMPANY_COLUMNS = [
  "edinet_code",
  "securities_code",
  "legal_entity_number",
  "filer_name",
] as const;
