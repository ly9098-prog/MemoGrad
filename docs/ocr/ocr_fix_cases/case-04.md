# 案例四：代码行保护与选项恢复

[返回 OCR 修复案例索引](../OCR_FIX_CASES.md)

##### 案例四 ✅ 已修复

修复：`question_splitter.py` 新增 `_quarantine_code_regions()` 代码隔离 + `_reconstruct_code_lines()` 断裂代码行合并 + `_is_code_line()` 避免代码被当选项

回归测试：`test_bugs_stack_and_code_cases::TestCase4_False1_CodeNotOptions`

###### 原题

```tex
12. 经过以下栈的操作后，变量 $x$ 的值为（ ）。

InitStack(st); Push(st, a); Push(st, b); Pop(st, x); GetTop(st, x);

A. a
B. b
C. NULL
D. false

答案：A
```

###### 图片核对后的期望解析数据

```json
{
  "parsed_content": {
    "text": "经过以下栈的操作后，变量 x 的值为（ ）。\nInitStack(st); Push(st, a); Push(st, b); Pop(st, x); GetTop(st, x);"
  },
  "parsed_options": {
    "A": "a",
    "B": "b",
    "C": "NULL",
    "D": "false"
  },
  "parsed_answer": "A",
  "parsed_analysis": "先入栈 a，再入栈 b；Pop(st, x) 后 x=b 且 b 出栈；GetTop(st, x) 读取当前栈顶 a 并赋给 x，所以最终 x=a。"
}
```

###### 异常点 / 修复要求

- 代码中的参数 `a`、`b` 被误切成选项，导致题干只剩 `InitStack(st); Push(st,`。
- OCR 原文中选项顺序为 `D/C/B/A`，需要按选项键恢复为 `A/B/C/D`，而不是按出现顺序污染题干。
- 对包含 `InitStack/Push/Pop/GetTop`、分号、括号的片段应触发代码完整性保护：从首个函数调用连续保留到最后一个分号。
- `GetTop(st, x)` 会覆盖 `Pop(st, x)` 后的 x 值，答案应为 `A`。

###### 来源

"\ocr_test\images\failure\false-cases\ "

###### 导入后进入审核（题干代码内容不完整）

~~~tex
12.经过以下栈的操作后，变量x的值为( )。
InitStack(st); Push(st,
a); Push(st,
b); Pop(st, x); GetTop(st, x) ;
D.false
C.NULL
B.b
A.a
~~~

###### OCR 原文 / 导入原始信息

~~~tex
12.经过以下栈的操作后，变量x的值为( )。
InitStack(st); Push(st,
a); Push(st,
b); Pop(st, x); GetTop(st, x) ;
D.false
C.NULL
B.b
A.a
~~~

###### 解析数据

```json
{
  "parsed_content": {
    "text": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,"
  },
  "parsed_options": {
    "A": "; Push(st,",
    "B": "; Pop(st, x); GetTop(st, x) ;",
    "C": "NULL",
    "D": "false"
  },
  "parsed_answer": null,
  "parsed_analysis": null
}
```

###### OCR / AI 原始数据

```json
{
  "raw_data": {
    "stem": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,",
    "code_blocks": [],
    "options": [
      {
        "key": "A",
        "text": "; Push(st,"
      },
      {
        "key": "B",
        "text": "; Pop(st, x); GetTop(st, x) ;"
      },
      {
        "key": "C",
        "text": "NULL"
      },
      {
        "key": "D",
        "text": "false"
      }
    ],
    "answer": "",
    "analysis": "",
    "subject": "",
    "question_type": "single_choice",
    "raw_text": "12.经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,\na); Push(st,\nb); Pop(st, x); GetTop(st, x) ;\nD.false\nC.NULL\nB.b\nA.a",
    "knowledge_points": [],
    "difficulty": 3,
    "source": {
      "file": "false_1.png",
      "page": 1,
      "type": "image"
    },
    "is_valid": false,
    "errors": [
      "missing_answer"
    ],
    "warnings": [
      "ocr_contamination_detected",
      "ocr_quality:code_line_break_suspicious",
      "ocr_quality:watermark_noise_detected",
      "missing_answer_for_objective_question"
    ],
    "stem_hash": "871d8b6e",
    "confidence_score": 0.7,
    "validation_status": "passed",
    "failure_reason": [
      "missing_answer_for_objective_question"
    ],
    "retry_recommended": false,
    "ocr_quality_flags": [
      "code_line_break_suspicious",
      "watermark_noise_detected"
    ],
    "risk_flags": [],
    "decision_trace": [
      {
        "stage": "ocr_quality_gate",
        "result": "blocked",
        "reason": "score=0.55 flags=['code_line_break_suspicious', 'watermark_noise_detected']"
      },
      {
        "stage": "validation",
        "result": "pass",
        "reason": "missing_answer_for_objective_question"
      },
      {
        "stage": "ai_repair",
        "result": "rejected",
        "reason": "options_modified_by_ai"
      },
      {
        "stage": "review",
        "result": "pending",
        "reason": "written_to_review_queue"
      }
    ],
    "trace": [
      {
        "stage": "ocr_raw_input",
        "strategy": "passthrough",
        "input_source": "raw_ocr",
        "parent_stage": null,
        "input_preview": "12.经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,\na); Push(st,\nb); Pop(st, x); GetTop(st, x) ;\nD.false\nC.NULL\nB.b\nA.a",
        "output_preview": "12.经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,\na); Push(st,\nb); Pop(st, x); GetTop(st, x) ;\nD.false\nC.NULL\nB.b\nA.a",
        "status": "observed",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "raw_text length=115"
      },
      {
        "stage": "ocr_quality_gate",
        "strategy": "rule",
        "input_source": "raw_ocr",
        "parent_stage": null,
        "input_preview": "12.经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,\na); Push(st,\nb); Pop(st, x); GetTop(st, x) ;\nD.false\nC.NULL\nB.b\nA.a",
        "output_preview": "{'passed': False, 'ocr_quality_flags': ['code_line_break_suspicious', 'watermark_noise_detected'], 'ocr_contamination_score': 0.55}",
        "status": "success",
        "duration_ms": 0.65,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [
            {
              "before": "12.经过以下栈的操作后，变量x的值为( )。 InitStack(st); Push(st, a); Push(st, b); Pop(st, x); GetTop(st, x) ; D.false C.NULL B.b A.a",
              "after": "{'passed': False, 'ocr_quality_flags': ['code_line_break_suspicious', 'watermark_noise_detected'], 'ocr_contamination_score': 0.55}"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      },
      {
        "stage": "stem_extraction",
        "strategy": "observation",
        "input_source": "raw_ocr",
        "parent_stage": "ocr_quality_gate",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "stem length=44"
      },
      {
        "stage": "noise_filtering",
        "strategy": "rule",
        "input_source": "stem",
        "parent_stage": "stem_extraction",
        "input_preview": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,",
        "output_preview": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,",
        "status": "success",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": ""
      },
      {
        "stage": "options_extraction",
        "strategy": "rule",
        "input_source": "raw_ocr",
        "parent_stage": "stem_extraction",
        "input_preview": "{'A': '; Push(st,', 'B': '; Pop(st, x); GetTop(st, x) ;', 'D': 'false', 'C': 'NULL'}",
        "output_preview": "[{'key': 'A', 'text': '; Push(st,'}, {'key': 'B', 'text': '; Pop(st, x); GetTop(st, x) ;'}, {'key': 'C', 'text': 'NULL'}, {'key': 'D', 'text': 'false'}]",
        "status": "success",
        "duration_ms": 0.07,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [
            {
              "before": "{'A':",
              "after": "[{'key': 'A', 'text':"
            },
            {
              "before": "Push(st,', 'B':",
              "after": "Push(st,'}, {'key': 'B', 'text':"
            },
            {
              "before": ";', 'D': 'false', 'C': 'NULL'}",
              "after": ";'}, {'key': 'C', 'text': 'NULL'}, {'key': 'D', 'text': 'false'}]"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      },
      {
        "stage": "options_extraction",
        "strategy": "options_trace",
        "input_source": "intermediate",
        "parent_stage": null,
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "options_found_in": "classifier_gate",
        "options_origin": "classifier_gate",
        "options_confidence": 1,
        "options_failure_reason": null,
        "note": "option_count=4"
      },
      {
        "stage": "question_type_detection",
        "strategy": "observation",
        "input_source": "intermediate",
        "parent_stage": "options_extraction",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "type=single_choice"
      },
      {
        "stage": "consistency_check",
        "strategy": "observation",
        "input_source": "intermediate",
        "parent_stage": "question_type_detection",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "consistent=True"
      },
      {
        "stage": "code_detection",
        "strategy": "rule",
        "input_source": "stem",
        "parent_stage": "noise_filtering",
        "input_preview": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,",
        "output_preview": "False",
        "status": "success",
        "duration_ms": 0.13,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [
            {
              "before": "经过以下栈的操作后，变量x的值为( )。 InitStack(st); Push(st,",
              "after": "False"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      },
      {
        "stage": "vision_fallback",
        "strategy": "observation",
        "input_source": "fallback",
        "parent_stage": "code_integrity_check",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "attempted=None status=None"
      },
      {
        "stage": "output_normalization",
        "strategy": "pipeline",
        "input_source": "final",
        "parent_stage": "vision_fallback",
        "input_preview": "{'schema_version': 'v1', 'subject_id': None, 'subject': '', 'question_type': 'single_choice', 'stem': '经过以下栈的操作后，变量x的值为( )。\\nInitStack(st); Push(st,', 'options': [{'key': 'A', 'text': '; Push(st,'}, {...[+6011]",
        "output_preview": "{'stem': '经过以下栈的操作后，变量x的值为( )。\\nInitStack(st); Push(st,', 'code_blocks': [], 'options': [{'key': 'A', 'text': '; Push(st,'}, {'key': 'B', 'text': '; Pop(st, x); GetTop(st, x) ;'}, {'key': 'C', 'text':...[+6010]",
        "status": "success",
        "duration_ms": 0.78,
        "delta": {
          "added_tokens": [
            "'code_blocks':",
            "[],",
            "'subject':",
            "'',",
            "'question_type':",
            "'single_choice',"
          ],
          "removed_tokens": [
            "'is_frozen':",
            "True,",
            "'options_classified':",
            "'options_classify_reason':",
            "'frozen_options_present',"
          ],
          "modified_regions": [
            {
              "before": "{'schema_version': 'v1', 'subject_id': None, 'subject': '', 'question_type': 'single_choice', 'stem':",
              "after": "{'stem':"
            },
            {
              "before": "status=None'}]}",
              "after": "status=None'}], 'is_frozen': True, 'options_classified': True, 'options_classify_reason': 'frozen_options_present', 'schema_version': 'v1'}"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      }
    ],
    "is_frozen": true,
    "options_classified": true,
    "options_classify_reason": "frozen_options_present",
    "schema_version": "v1",
    "ai_validation": {
      "is_valid": true,
      "issues": [],
      "severity": "none"
    }
  },
  "ai_metadata": {
    "is_valid": false,
    "errors": [
      "missing_answer"
    ],
    "warnings": [
      "ocr_contamination_detected",
      "ocr_quality:code_line_break_suspicious",
      "ocr_quality:watermark_noise_detected",
      "missing_answer_for_objective_question"
    ],
    "knowledge_points": [],
    "difficulty": 3,
    "stem_hash": "871d8b6e",
    "decision_trace": [
      {
        "stage": "ocr_quality_gate",
        "result": "blocked",
        "reason": "score=0.55 flags=['code_line_break_suspicious', 'watermark_noise_detected']"
      },
      {
        "stage": "validation",
        "result": "pass",
        "reason": "missing_answer_for_objective_question"
      },
      {
        "stage": "ai_repair",
        "result": "rejected",
        "reason": "options_modified_by_ai"
      },
      {
        "stage": "review",
        "result": "pending",
        "reason": "written_to_review_queue"
      }
    ],
    "trace": [
      {
        "stage": "ocr_raw_input",
        "strategy": "passthrough",
        "input_source": "raw_ocr",
        "parent_stage": null,
        "input_preview": "12.经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,\na); Push(st,\nb); Pop(st, x); GetTop(st, x) ;\nD.false\nC.NULL\nB.b\nA.a",
        "output_preview": "12.经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,\na); Push(st,\nb); Pop(st, x); GetTop(st, x) ;\nD.false\nC.NULL\nB.b\nA.a",
        "status": "observed",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "raw_text length=115"
      },
      {
        "stage": "ocr_quality_gate",
        "strategy": "rule",
        "input_source": "raw_ocr",
        "parent_stage": null,
        "input_preview": "12.经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,\na); Push(st,\nb); Pop(st, x); GetTop(st, x) ;\nD.false\nC.NULL\nB.b\nA.a",
        "output_preview": "{'passed': False, 'ocr_quality_flags': ['code_line_break_suspicious', 'watermark_noise_detected'], 'ocr_contamination_score': 0.55}",
        "status": "success",
        "duration_ms": 0.65,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [
            {
              "before": "12.经过以下栈的操作后，变量x的值为( )。 InitStack(st); Push(st, a); Push(st, b); Pop(st, x); GetTop(st, x) ; D.false C.NULL B.b A.a",
              "after": "{'passed': False, 'ocr_quality_flags': ['code_line_break_suspicious', 'watermark_noise_detected'], 'ocr_contamination_score': 0.55}"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      },
      {
        "stage": "stem_extraction",
        "strategy": "observation",
        "input_source": "raw_ocr",
        "parent_stage": "ocr_quality_gate",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "stem length=44"
      },
      {
        "stage": "noise_filtering",
        "strategy": "rule",
        "input_source": "stem",
        "parent_stage": "stem_extraction",
        "input_preview": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,",
        "output_preview": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,",
        "status": "success",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": ""
      },
      {
        "stage": "options_extraction",
        "strategy": "rule",
        "input_source": "raw_ocr",
        "parent_stage": "stem_extraction",
        "input_preview": "{'A': '; Push(st,', 'B': '; Pop(st, x); GetTop(st, x) ;', 'D': 'false', 'C': 'NULL'}",
        "output_preview": "[{'key': 'A', 'text': '; Push(st,'}, {'key': 'B', 'text': '; Pop(st, x); GetTop(st, x) ;'}, {'key': 'C', 'text': 'NULL'}, {'key': 'D', 'text': 'false'}]",
        "status": "success",
        "duration_ms": 0.07,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [
            {
              "before": "{'A':",
              "after": "[{'key': 'A', 'text':"
            },
            {
              "before": "Push(st,', 'B':",
              "after": "Push(st,'}, {'key': 'B', 'text':"
            },
            {
              "before": ";', 'D': 'false', 'C': 'NULL'}",
              "after": ";'}, {'key': 'C', 'text': 'NULL'}, {'key': 'D', 'text': 'false'}]"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      },
      {
        "stage": "options_extraction",
        "strategy": "options_trace",
        "input_source": "intermediate",
        "parent_stage": null,
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "options_found_in": "classifier_gate",
        "options_origin": "classifier_gate",
        "options_confidence": 1,
        "options_failure_reason": null,
        "note": "option_count=4"
      },
      {
        "stage": "question_type_detection",
        "strategy": "observation",
        "input_source": "intermediate",
        "parent_stage": "options_extraction",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "type=single_choice"
      },
      {
        "stage": "consistency_check",
        "strategy": "observation",
        "input_source": "intermediate",
        "parent_stage": "question_type_detection",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "consistent=True"
      },
      {
        "stage": "code_detection",
        "strategy": "rule",
        "input_source": "stem",
        "parent_stage": "noise_filtering",
        "input_preview": "经过以下栈的操作后，变量x的值为( )。\nInitStack(st); Push(st,",
        "output_preview": "False",
        "status": "success",
        "duration_ms": 0.13,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [
            {
              "before": "经过以下栈的操作后，变量x的值为( )。 InitStack(st); Push(st,",
              "after": "False"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      },
      {
        "stage": "vision_fallback",
        "strategy": "observation",
        "input_source": "fallback",
        "parent_stage": "code_integrity_check",
        "input_preview": "",
        "output_preview": "",
        "status": "info",
        "duration_ms": 0,
        "delta": {
          "added_tokens": [],
          "removed_tokens": [],
          "modified_regions": [],
          "has_changed": false
        },
        "notes": "attempted=None status=None"
      },
      {
        "stage": "output_normalization",
        "strategy": "pipeline",
        "input_source": "final",
        "parent_stage": "vision_fallback",
        "input_preview": "{'schema_version': 'v1', 'subject_id': None, 'subject': '', 'question_type': 'single_choice', 'stem': '经过以下栈的操作后，变量x的值为( )。\\nInitStack(st); Push(st,', 'options': [{'key': 'A', 'text': '; Push(st,'}, {...[+6011]",
        "output_preview": "{'stem': '经过以下栈的操作后，变量x的值为( )。\\nInitStack(st); Push(st,', 'code_blocks': [], 'options': [{'key': 'A', 'text': '; Push(st,'}, {'key': 'B', 'text': '; Pop(st, x); GetTop(st, x) ;'}, {'key': 'C', 'text':...[+6010]",
        "status": "success",
        "duration_ms": 0.78,
        "delta": {
          "added_tokens": [
            "'code_blocks':",
            "[],",
            "'subject':",
            "'',",
            "'question_type':",
            "'single_choice',"
          ],
          "removed_tokens": [
            "'is_frozen':",
            "True,",
            "'options_classified':",
            "'options_classify_reason':",
            "'frozen_options_present',"
          ],
          "modified_regions": [
            {
              "before": "{'schema_version': 'v1', 'subject_id': None, 'subject': '', 'question_type': 'single_choice', 'stem':",
              "after": "{'stem':"
            },
            {
              "before": "status=None'}]}",
              "after": "status=None'}], 'is_frozen': True, 'options_classified': True, 'options_classify_reason': 'frozen_options_present', 'schema_version': 'v1'}"
            }
          ],
          "has_changed": true
        },
        "notes": ""
      }
    ],
    "risk_flags": null
  }
}

```
