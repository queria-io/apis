// 2 部門の小さな表。投入係数 A = [[0.1, 0.2], [0.3, 0.1]]、輸入係数 M = [0.2, 0]
// (I - (I - M)A) = [[0.92, -0.16], [-0.3, 0.9]]、行列式 0.78 なので逆行列は [[0.9, 0.16], [0.3, 0.92]] / 0.78
import type { Model } from "../src/impact";

export const A = [
  [0.1, 0.2],
  [0.3, 0.1],
];

export const model: Model = {
  sectors: [
    {
      code: "01",
      name: "農業",
      import_coefficient: 0.2,
      value_added_ratio: 0.5,
      compensation_ratio: 0.3,
      household_consumption_share: 0.25,
    },
    {
      code: "02",
      name: "サービス",
      import_coefficient: 0,
      value_added_ratio: 0.6,
      compensation_ratio: 0.4,
      household_consumption_share: 0.75,
    },
  ],
  inverse: Float64Array.from([0.9, 0.16, 0.3, 0.92], (x) => x / 0.78),
};
