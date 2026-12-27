# 案例三：下标篡改拦截

[返回 OCR 修复案例索引](../OCR_FIX_CASES.md)

##### 案例三 ✅ 已修复

修复：`ai_repair.py` 新增 `_detect_subscript_changes()` 安全门禁，拦截无证据的下标改写

回归测试：`test_bugs_stack_and_code_cases::TestCase3_False5_SubscriptSafety + TestSubscriptSafetyGate`

###### 原题

```tex
20. 若栈的输入序列是 $P_1,P_2,\cdots,P_n$，输出序列是 $1,2,3,\cdots,n$，若 $P_3=1$，则 $P_1$ 的值（ ）。

A. 可能是 2
B. 一定是 2
C. 不可能是 2
D. 不可能是 3

答案：C
```

###### 图片核对后的期望解析数据

```json
{
  "parsed_content": {
    "text": "若栈的输入序列是 $P_1,P_2,\cdots,P_n$，输出序列是 $1,2,3,\cdots,n$，若 $P_3=1$，则 $P_1$ 的值（ ）。"
  },
  "parsed_options": {
    "A": "可能是 2",
    "B": "一定是 2",
    "C": "不可能是 2",
    "D": "不可能是 3"
  },
  "parsed_answer": "C",
  "parsed_analysis": "若第三个入栈元素为 1，则 1 出栈后，栈顶必须能继续输出 2，因此前两个入栈元素中 $P_2$ 必须为 2，$P_1$ 不可能为 2。"
}
```

###### 异常点 / 修复要求

- OCR 将 `$P_1,P_2,\cdots,P_n$` 破坏为 `P,P^{2},",Pn`，将 `$P_3=1$` 误作 `Ps=1`。
- 当前修复已能重建大部分题干与选项，但仍缺少客观题答案。
- 该类栈题应保留下标数字，尤其是 `$P_1$、$P_2$、$P_3$` 的角色不能互换。

###### 来源

"\ocr_test\images\failure\false-cases\ "

###### 导入后进入审核（选项被识别入题干区域，且题干代码内容不完整）

~~~tex
20.若栈的输入序列是P,P^{2},",Pn,输出序列是1,2,3,"",n,若Ps=1,则 P的值()。
A.可能是 2
B.一定是 2
C.不可能是 2
D.不可能是 3
~~~

###### OCR 原文 / 导入原始信息

~~~tex
20.若栈的输入序列是P,P^{2},",Pn,输出序列是1,2,3,"",n,若Ps=1,则 P的值()。
A.可能是 2
B.一定是 2
C.不可能是 2
D.不可能是 3
~~~

###### 解析数据

```json
{
  "parsed_content": {
    "text": "若栈的输入序列是 $P_1, P_2, \\ldots, P_n$，输出序列是 $1,2,3,\\ldots,n$，若 $P_1=1$，则 $P_2$ 的值( )。"
  },
  "parsed_options": {
    "A": "可能是 2",
    "B": "一定是 2",
    "C": "不可能是 2",
    "D": "不可能是 3"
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
    "stem": "若栈的输入序列是 $P_1, P_2, \\ldots, P_n$，输出序列是 $1,2,3,\\ldots,n$，若 $P_1=1$，则 $P_2$ 的值( )。",
    "options": [
      {
        "key": "A",
        "text": "可能是 2"
      },
      {
        "key": "B",
        "text": "一定是 2"
      },
      {
        "key": "C",
        "text": "不可能是 2"
      },
      {
        "key": "D",
        "text": "不可能是 3"
      }
    ],
    "frozen_options_restored": true,
    "options_preserved": false,
    "blank_option_groups": [],
    "answer": "",
    "analysis": "",
    "raw_text": "20.若栈的输入序列是P,P^{2},\",Pn,输出序列是1,2,3,\"\",n,若Ps=1,则 P的值()。\nA.可能是 2\nB.一定是 2\nC.不可能是 2\nD.不可能是 3",
    "knowledge_points": [],
    "difficulty": 3,
    "source": {
      "file": "false_5.png",
      "page": 1,
      "type": "image"
    },
    "is_valid": true,
    "errors": [],
    "warnings": [
      "missing_answer_for_objective_question"
    ],
    "stem_hash": "21ccfd8f",
    "confidence_score": 0.8,
    "risk_flags": [],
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
    "stem_hash": "21ccfd8f",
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
    "risk_flags": null
  }
}

```
