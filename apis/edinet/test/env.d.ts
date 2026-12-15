declare module "virtual:fixture" {
  /** test/fixture/ の Parquet と目録。キーは test/fixture/ からの相対パス */
  const files: Record<string, ArrayBuffer>;
  export default files;
}
