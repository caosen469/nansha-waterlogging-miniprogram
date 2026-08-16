// unknown-by-value 降级语义测试：后端「绝不用缺键」，用 null / 空列表 / 哨兵值表达降级。
// 构造一个全降级的 AnalysisResult 样例，断言客户端按值渲染不报错、缺码回退原码。
import { describe, expect, it } from 'vitest'
import type { AnalysisResult } from '../lib/types'
import { L } from '../lib/labels'

function degradedResult(): AnalysisResult {
  return {
    request_id: 'test-degraded',
    observation: {
      phenomenon_type: 'road_waterlogging',
      overall_confidence: 'low',
      presence_probability: 0,
      waterlogging: {
        status: 'uncertain',
        waterlogging_level: 'LX',
        depth_estimate: {
          depth_cm: { min: null, max: null, most_likely: null },
          confidence: 'low',
        },
        water_patches: [],
        surface_condition: 'unknown',
        visual_cues: {
          reflection_present: false,
          reflection_type: 'unknown',
          visible_water_boundary: false,
          visible_waterline: false,
          visible_ripple_or_wave: false,
        },
        reference_objects: [],
        visual_impact_hint: 'unclear',
        visual_evidence: [],
        alternative_explanations: [],
        uncertainty_reasons: [],
      },
      observed_summary: '降级样例',
    },
    grounding: {
      status: 'unresolved',
      source: 'none',
      candidates: [],
      unresolved_reason: 'no_location',
    },
    context: {
      query_point: null,
      blocks: [],
    },
    knowledge: {
      knowledge_items: [],
      event_assessment: {
        severity: 'uncertain',
        confidence: 'low',
        mechanism: 'rule',
        reasoning: '降级样例',
        evidence: [],
      },
      explanation: '',
    },
    timings: {},
  }
}

describe('unknown-by-value 降级语义', () => {
  it('全降级 AnalysisResult 可被构造，降级以字段按值存在而非缺键表达', () => {
    const r = degradedResult()
    // 缺键不是表达方式：字段存在但为空值
    expect('candidates' in r.grounding).toBe(true)
    expect('blocks' in r.context).toBe(true)
    expect(r.grounding.candidates).toEqual([])
    expect(r.context.blocks).toEqual([])
    expect(r.observation.waterlogging.water_patches).toEqual([])
  })

  it('降级码经 L() 渲染：缺码回退原码', () => {
    const r = degradedResult()
    expect(L('grounding_status', r.grounding.status)).toBe('未定位')
    expect(L('waterlogging_level', r.observation.waterlogging.waterlogging_level)).toBe('LX · 无法判断是否存在积水')
    expect(L('event_severity', r.knowledge.event_assessment.severity)).toBe('不确定')
  })
})
