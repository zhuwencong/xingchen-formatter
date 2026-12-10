# 一次整理底稿 再按平台输出

这是一篇功能验收示例，包含三张图片、一个代码块、一个表格和两个外链。配套图片在 `images` 文件夹内；使用文章包可直接恢复图片，单独导入本文件时可在图片面板补充对应文件。

## 内容结构

先保留段落、重点和图片位置，再统一调整版式。

![内容整理示意](images/layout-01.png)

> 不同平台有不同的编辑规则，发布前请保存草稿并重新打开核对。

- 一份统一底稿。
- 各平台独立生成输出。
  - 保留平台支持的结构。
  - 对复杂格式提供转换说明。

## 代码与表格

```javascript
const article = { title: '一份底稿', platforms: 7 };
console.log(article.title);
```

| 内容 | 处理方式 |
| --- | --- |
| 正文 | 统一整理，分别输出 |
| 图片 | 保存文件，后台核对 |

![多平台输出示意](images/layout-02.png)

参考阅读：[浏览器剪贴板说明](https://developer.mozilla.org/zh-CN/docs/Web/API/Clipboard_API)、[Markdown 基础语法](https://www.markdownguide.org/basic-syntax/)。

## 复制前核对

![图片核对流程示意](images/layout-03.png)

核对正文、表格内容和图片顺序。公众号复制会按参考策略添加外部来源，资讯平台会把表格与代码整理为文字。
