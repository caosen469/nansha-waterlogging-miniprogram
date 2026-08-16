// 骨架空壳页：证明契约镜像（lib/labels.ts 的 L()）能在小程序运行时直跑。
import { L } from '../../lib/labels'

Page({
  data: {
    stageCode: 'observation',
    stageLabel: L('stage', 'observation'),
  },
})
