import { defineConfig } from "vitest/config";

// 計算と API は Worker の外 (Node) で試す。データは test/model.ts の 2 部門の表を渡す
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
