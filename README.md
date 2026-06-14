# WordRoots

WordRoots 是一个面向移动端的英语词根、前缀、后缀检索原型。

## 项目结构

- `mobile/`：Expo + React Native + TypeScript 移动端应用。
- `tools/`：数据抓取和结构化脚本。
- `data/`：抓取后的完整数据备份。

## 当前功能

- 按关键词搜索词根、前缀、后缀。
- 支持按类型筛选：全部、词根、前缀、后缀。
- 查看条目释义、例词、词性、中文解释和构词拆解。
- 数据随 App 打包。

## 常用命令

```powershell
cd mobile #进入mobile文件夹。
npm install #安装项目需要的依赖
npm run typecheck #检查 TypeScript 类型错误
npm run start #启动项目的开发服务器
```

## 数据说明

抓取脚本会读取公开的词根/词缀索引页和详情页，并生成以下文件：

- `data/word_roots.xxenglish.json`：根目录下的完整数据备份。
- `mobile/src/data/wordRoots.json`：移动端当前直接使用的数据文件。
- `mobile/src/data/wordRoots.meta.json`：数据统计摘要。

重新抓取数据：

```powershell
python tools\scrape_xxenglish_roots.py --sleep 0.03
```

## 后续

- 如果数据量继续增大，可以把 JSON 查询替换成 `expo-sqlite` 本地数据库。
- DXD优化UI
- 视情况选择是否做复习计划、单词卡片之类的功能
