# 案例六：结构体代码块与遍历序列

[返回 OCR 修复案例索引](../OCR_FIX_CASES.md)

##### 案例六（新增：结构体代码块 + 二叉树遍历题）✅ 已修复

修复：`question_splitter.py` frozen option stem stripping + `code_integrity.py` 乱码检测 + `answer_matcher.py` 显式答案提取 + `question_normalizer.py` quality_status 单调性

回归测试：`test_logs_ocr_code_test_2.py`（10 个测试）+ `TestCase5_*`

###### 原题

```tex
2. 已知二叉树的结点结构定义如下，若一棵二叉树的中序遍历序列为 DBEAFC，后序遍历序列为 DEBFCA，则其前序遍历序列为：

typedef struct BiTNode {
    char data;
    struct BiTNode *lchild, *rchild;
} BiTNode, *BiTree;

A. ABDECF
B. ABDCEF
C. ABDFEC
D. ACBEDF

答案：A
```

###### 来源

`ocr_code_test_2.png`

###### 图片核对后的期望解析数据

```json
{
  "parsed_content": {
    "text": "已知二叉树的结点结构定义如下，若一棵二叉树的中序遍历序列为 DBEAFC，后序遍历序列为 DEBFCA，则其前序遍历序列为：",
    "code_blocks": [
      "typedef struct BiTNode {\n    char data;\n    struct BiTNode *lchild, *rchild;\n} BiTNode, *BiTree;"
    ]
  },
  "parsed_options": {
    "A": "ABDECF",
    "B": "ABDCEF",
    "C": "ABDFEC",
    "D": "ACBEDF"
  },
  "parsed_answer": "A",
  "parsed_analysis": "后序遍历最后一个结点 A 为根；中序序列 DBEAFC 以 A 分为左子树 DBE、右子树 FC。左子树后序 DEB，根为 B，前序为 BDE；右子树后序 FC，根为 C，前序为 CF。所以整棵树前序为 ABDECF。"
}
```

###### 异常点 / 修复要求

- 题干中包含 C 语言结构体定义，应整体识别为代码块，不能将 `char data`、`lchild/rchild` 或 `BiTree` 拆入题干/选项。
- 遍历序列 `DBEAFC`、`DEBFCA`、选项 `ABDECF/ABDCEF/ABDFEC/ACBEDF` 都是连续大写字母，应按字符串保留，不应自动加空格或拆字。
- 图片底部已有 `答案：A`，应从答案区回填 `parsed_answer`。
- 该样例用于验证“代码块保护 + 非数学连续字母串保护 + 图片答案区提取”。

###### 建议验收用例

```json
{
  "must_keep_code_block": true,
  "must_preserve_sequences": ["DBEAFC", "DEBFCA", "ABDECF", "ABDCEF", "ABDFEC", "ACBEDF"],
  "expected_answer": "A",
  "expected_question_type": "single_choice"
}
```

---
