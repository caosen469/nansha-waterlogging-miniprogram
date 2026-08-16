// 显示码本纯 TS 测试：L(group, code) 缺码回退原码 + 语义色档。
import { describe, expect, it } from 'vitest'
import { L, impactLevelColor, levelSeverity, severityColor } from '../lib/labels'

describe('L(group, code) 显示码本', () => {
  it('已知码 → 中文标签', () => {
    expect(L('phenomenon_type', 'road_waterlogging')).toBe('道路积水')
    expect(L('waterlogging_level', 'L3')).toBe('L3 · 约 10–20 cm')
    expect(L('stage', 'observation')).toBe('我所见')
  })

  it('缺码 → 回退原码', () => {
    expect(L('phenomenon_type', 'no_such_code')).toBe('no_such_code')
    expect(L('no_such_group', 'whatever')).toBe('whatever')
  })

  it('null / undefined / 空串 → 占位符', () => {
    expect(L('confidence', null)).toBe('—')
    expect(L('confidence', undefined)).toBe('—')
    expect(L('confidence', '')).toBe('—')
  })

  it('别名分组（confidence ↔ likelihood）', () => {
    expect(L('confidence', 'high')).toBe('高')
    expect(L('likelihood', 'low')).toBe('低')
  })

  it('语义色档', () => {
    expect(levelSeverity('L4')).toBe('d')
    expect(levelSeverity('L0')).toBe('s')
    expect(impactLevelColor('severe')).toBe('d')
    expect(severityColor('ordinary_puddle')).toBe('s')
  })
})
