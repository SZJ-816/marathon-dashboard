# 🏃 Marathon Statistics Dashboard

> 马拉松数据统计仪表盘 — 实时追踪全球马拉松世界纪录、排名、新闻

![Node.js](https://img.shields.io/badge/Node.js-18+-green) ![License](https://img.shields.io/badge/License-MIT-blue)

## 📖 功能特性

- **世界纪录** — 男子/女子马拉松、半程马拉松世界纪录及演变时间线
- **世界排名** — 历史最佳成绩 Top 20，支持搜索和排序
- **六大满贯** — 柏林、伦敦、波士顿、芝加哥、纽约、东京详细数据
- **其他赛事** — 瓦伦西亚、迪拜、巴黎、首尔等重要马拉松数据
- **亚洲区** — 亚洲纪录及各国排名
- **中国区** — 中国国家纪录、排名及国内主要赛事
- **箱根驿传** — 日本大学接力马拉松完整数据
- **实时新闻** — 通过RSS和网页抓取获取中英文马拉松新闻

## 🚀 快速启动

### 前置要求
- Node.js 18+

### 安装与运行

```bash
cd marathon-dashboard-server
npm install
npm start
```

访问 http://localhost:3000

### 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| PORT | 3000 | 服务器端口 |

## 📁 项目结构

```
marathon-dashboard/
├── server.js              # Express服务器入口
├── package.json
├── public/
│   └── marathon-dashboard.html  # 前端仪表盘
├── routes/
│   └── api.js             # API路由
└── services/
    ├── newsFetcher.js     # 新闻获取服务
    └── sseManager.js      # SSE实时推送管理
```

## 🔌 API接口

| 接口 | 方法 | 说明 |
|------|------|------|
| `/api/news` | GET | 获取新闻列表（可选 `?lang=zh` 过滤中文） |
| `/api/news/stream` | GET | SSE实时新闻推送 |
| `/api/health` | GET | 健康检查 |

## 🛠 技术栈

- **前端**: 原生 HTML/CSS/JavaScript（无框架依赖）
- **后端**: Node.js + Express
- **新闻获取**: RSS Parser + Cheerio网页抓取
- **实时推送**: Server-Sent Events (SSE)

## 📝 数据来源

- World Athletics (世界田径联合会)
- 各马拉松赛事官方网站
- 日本学生驿传竞技連盟
- Athletics Weekly / RunBlogRun / BBC Sport
- 搜狐跑步 / 新浪跑步

## 📄 License

MIT License