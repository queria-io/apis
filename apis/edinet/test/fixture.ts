// test/fixture/ (test/make-fixture.py) の Parquet を読む Data。目録 edinet.json の表ごとのファイルを、手元の Store で開く
import type { DataFile, Store } from "@queria-io/fdl";
import files from "virtual:fixture";

import { type Data, openData } from "../src/data";

/** 読んだ回数を数える手元の Store */
export const memoryStore = (log: { reads: number }): Store => ({
  text: async (key) => (files[key] ? new TextDecoder().decode(files[key]) : null),
  size: async (key) => files[key]?.byteLength ?? null,
  range: async (key, offset, length) => {
    const file = files[key];
    if (!file) throw new Error(`not found: ${key}`);
    log.reads += 1;
    return file.slice(offset, offset + length);
  },
});

const manifest = JSON.parse(new TextDecoder().decode(files["edinet.json"])) as {
  version: string;
  tables: Record<string, string[]>;
};

export const fixtureData = (log = { reads: 0 }): Data => {
  const store = memoryStore(log);
  const tableFiles = (table: string): DataFile[] | undefined =>
    manifest.tables[table]?.map((key) => ({ key, rows: 0, bytes: files[key]?.byteLength ?? 0 }));
  return openData(store, manifest.version, tableFiles);
};
