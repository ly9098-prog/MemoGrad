# 案例二：题干粘连与下标安全门禁

[返回 OCR 修复案例索引](../OCR_FIX_CASES.md)

##### 案例二 ✅ 已修复

修复：`question_normalizer.py` `_extract_stem()` 添加 inline option stripping + `ai_repair.py` 下标安全门禁 + 选项边界检测增强

回归测试：`test_bugs_stack_and_code_cases::TestCase2_False4_StemOptionAdhesion`

###### 原题

```tex
21. 若栈的输入序列是 $P_1,P_2,\cdots,P_n$，输出序列是 $1,2,3,\cdots,n$，若 $P_3=3$，则 $P_1$ 的值（ ）。

A. 可能是 2
B. 不可能是 1
C. 一定是 1
D. 一定是 2

答案：A
```

###### 图片核对后的期望解析数据

```json
{
  "parsed_content": {
    "text": "若栈的输入序列是 $P_1,P_2,\cdots,P_n$，输出序列是 $1,2,3,\cdots,n$，若 $P_3=3$，则 $P_1$ 的值（ ）。"
  },
  "parsed_options": {
    "A": "可能是 2",
    "B": "不可能是 1",
    "C": "一定是 1",
    "D": "一定是 2"
  },
  "parsed_answer": "A",
  "parsed_analysis": "当 $P_3=3$ 且输出为 $1,2,3,\cdots,n$ 时，$P_1$ 可以取 2，例如输入序列 $2,1,3,\cdots,n$ 可通过栈得到递增输出；因此选 A。"
}
```

###### 异常点 / 修复要求

- 图片中的条件是 `$P_3=3$`，不是 `$P_i=3$`。
- 题问 `$P_1$ 的值` 在 OCR/AI 修复中整体丢失，导致题干残缺。
- 选项 B 的 `1` 被误识别为 `(`，选项 D 的 `是2` 被截断。
- 题干与横排选项粘连时，应以 `A.` 作为选项起点回切题干，并继续抽取 B/C/D 的完整文本。

###### 来源

###### "\ocr_test\images\failure\false-cases\ "

###### 导入后进入审核

~~~tex
若栈的输入序列是 $ P_{1}, P_{2}, \cdots, P_{n} $，输出序列是 $ 1, 2, 3, \cdots, n $，若 $ P_{i}=3 $，则A. 可能是2 B. 不可能是( C. 一定是1 D. 一定
~~~

###### OCR 原文 / 导入原始信息

~~~tex
若栈的输入序列是 $ P_{1}, P_{2}, \cdots, P_{n} $，输出序列是 $ 1, 2, 3, \cdots, n $，若 $ P_{i}=3 $，则A. 可能是2 B. 不可能是( C. 一定是1 D. 一定
~~~

###### 解析数据（第一次修复结果）

```json
{
  "parsed_content": {
    "text": "若栈的输入序列是 $ P_{1}, P_{2}, \\cdots, P_{n} $，输出序列是 $ 1, 2, 3, \\cdots, n $，若 $ P_{i}=3 $，则"
  },
  "parsed_options": {
    "A": "可能是2",
    "B": "不可能是(",
    "C": "一定是1",
    "D": "一定"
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
    "stem": "若栈的输入序列是 $ P_{1}, P_{2}, \\cdots, P_{n} $，输出序列是 $ 1, 2, 3, \\cdots, n $，若 $ P_{i}=3 $，则",
    "options": [
      {
        "key": "A",
        "text": "可能是2"
      },
      {
        "key": "B",
        "text": "不可能是("
      },
      {
        "key": "C",
        "text": "一定是1"
      },
      {
        "key": "D",
        "text": "一定"
      }
    ],
    "frozen_options_restored": false,
    "options_preserved": true,
    "blank_option_groups": [],
    "answer": "",
    "analysis": "",
    "raw_text": "若栈的输入序列是 $ P_{1}, P_{2}, \\cdots, P_{n} $，输出序列是 $ 1, 2, 3, \\cdots, n $，若 $ P_{i}=3 $，则A. 可能是2 B. 不可能是( C. 一定是1 D. 一定",
    "knowledge_points": [],
    "difficulty": 3,
    "source": {
      "file": "false_4.png",
      "page": 1,
      "type": "image"
    },
    "is_valid": true,
    "errors": [],
    "warnings": [
      "missing_answer_for_objective_question"
    ],
    "stem_hash": "94669c71",
    "confidence_score": 0.7,
    "risk_flags": [
      "fallback_low_confidence"
    ],
    "decision_trace": [
      {
        "stage": "ai_repair",
        "result": "repaired",
        "reason": "stem_cleaned;options_structured;type_detected;missing_answer"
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
    "stem_hash": "94669c71",
    "decision_trace": [
      {
        "stage": "ai_repair",
        "result": "repaired",
        "reason": "stem_cleaned;options_structured;type_detected;missing_answer"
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
