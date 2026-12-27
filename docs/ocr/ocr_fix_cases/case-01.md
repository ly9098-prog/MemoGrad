# 案例一：横排选项切分与下标保真

[返回 OCR 修复案例索引](../OCR_FIX_CASES.md)

##### 案例一 ✅ 已修复

修复：横排选项切分增强（`question_splitter.py` inline pattern 支持中文逗号边界）+ inline option stem stripping（`question_normalizer.py`）

回归测试：`test_bugs_stack_and_code_cases::TestCase1_False3_StackHorizontalOptions`

###### 原题

```tex
22. 已知栈的入栈序列是 $1,2,3,4$，其出栈序列为 $P_1,P_2,P_3,P_4$，则 $P_2,P_4$ 不可能是（ ）。

A. $2,4$
B. $2,1$
C. $4,3$
D. $3,4$

答案：C
```

###### 图片核对后的期望解析数据

```json
{
  "parsed_content": {
    "text": "已知栈的入栈序列是 $1,2,3,4$，其出栈序列为 $P_1,P_2,P_3,P_4$，则 $P_2,P_4$ 不可能是（ ）。"
  },
  "parsed_options": {
    "A": "2,4",
    "B": "2,1",
    "C": "4,3",
    "D": "3,4"
  },
  "parsed_answer": "C",
  "parsed_analysis": "栈输入序列为 1,2,3,4。可行出栈序列中不存在 $P_2=4$ 且 $P_4=3$ 的情况，因此 $P_2,P_4$ 不可能是 4,3。"
}
```

###### 异常点 / 修复要求

- 题干首项 `1`、右括号和多个下标被漏识别，`P_1,P_2,P_3,P_4` 被压缩为 `P、P、P、P`。
- 选项 B、D 被截断，`2,1` 识别为 `2、`，`3,4` 识别为 `3,`。
- 单行横排选项需要在 `A./B./C./D.` 之间重新切分，并保留逗号后的数字。
- 客观题应补回图片答案/可判定答案 `C`，不能仅给 `missing_answer_for_objective_question`。

###### 来源

"\ocr_test\images\failure\false-cases\ "

###### 导入后进入审核

~~~tex
已知栈的入栈序列是(2,3,4,其出栈序列为P、P、P、P、则P、P不可

A. 2,4 B. 2、C. 4,3 D. 3,
~~~

###### OCR 原文 / 导入原始信息

~~~tex
已知栈的入栈序列是(2,3,4,其出栈序列为P、P、P、P、则P、P不可

A. 2,4 B. 2、C. 4,3 D. 3,
~~~

###### 解析数据

```json
{
  "parsed_content": {
    "text": "已知栈的入栈序列是(2,3,4)，其出栈序列为P、P、P、P、，则P、P不可"
  },
  "parsed_options": {
    "A": "2,4",
    "B": "2、",
    "C": "4,3",
    "D": "3,"
  },
  "parsed_answer": null,
  "parsed_analysis": null
}
```

###### OCR / AI 原始数据

```json
{
  "raw_data": {
    "schema_version": "v1",
    "subject": "",
    "question_type": "single_choice",
    "stem": "已知栈的入栈序列是(2,3,4)，其出栈序列为P、P、P、P、，则P、P不可",
    "options": [
      {
        "key": "A",
        "text": "2,4"
      },
      {
        "key": "B",
        "text": "2、"
      },
      {
        "key": "C",
        "text": "4,3"
      },
      {
        "key": "D",
        "text": "3,"
      }
    ],
    "frozen_options_restored": false,
    "options_preserved": true,
    "blank_option_groups": [],
    "answer": "",
    "analysis": "",
    "raw_text": "已知栈的入栈序列是(2,3,4,其出栈序列为P、P、P、P、则P、P不可\n\nA. 2,4 B. 2、C. 4,3 D. 3,",
    "knowledge_points": [],
    "difficulty": 3,
    "source": {
      "file": "false_3.png",
      "page": 1,
      "type": "image"
    },
    "is_valid": true,
    "errors": [],
    "warnings": [
      "missing_answer_for_objective_question"
    ],
    "stem_hash": "4f6ce390",
    "confidence_score": 0.5,
    "risk_flags": [
      "fallback_low_confidence"
    ],
    "decision_trace": [
      {
        "stage": "ai_repair",
        "result": "repaired",
        "reason": "stem_cleaned;options_structured;type_detected"
      },
      {
        "stage": "review",
        "result": "pending",
        "reason": "written_to_review_queue"
      }
    ],
    "ai_validation": {
      "is_valid": true,
      "issues": [],
      "severity": "none"
    }
  },
  "ai_metadata": {
    "is_valid": true,
    "errors": [],
    "warnings": [
      "missing_answer_for_objective_question"
    ],
    "knowledge_points": [],
    "difficulty": 3,
    "stem_hash": "4f6ce390",
    "decision_trace": [
      {
        "stage": "ai_repair",
        "result": "repaired",
        "reason": "stem_cleaned;options_structured;type_detected"
      },
      {
        "stage": "review",
        "result": "pending",
        "reason": "written_to_review_queue"
      }
    ],
    "trace": [],
    "risk_flags": [
      "fallback_low_confidence"
    ]
  }
}

```
