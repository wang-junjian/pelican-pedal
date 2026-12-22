# 鹈鹕兜风记 · Pelican Pedal

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![GitHub Pages](https://img.shields.io/badge/Play-Online-159a9c)](https://wangjunjian.com/pelican-pedal/)

### [▶ 点击在线试玩：https://wangjunjian.com/pelican-pedal](https://wangjunjian.com/pelican-pedal/)

> 长喙一吞，烦恼全没！骑上薄荷绿小单车，在椰林海风里一路冲向灯塔。
> A sunny 3D arcade cycling game starring a pelican in a captain's hat — built with Three.js, TypeScript and React.

![Pelican Pedal 标题画面](screenshots/title.png)

**Pelican Pedal**（鹈鹕兜风记）是一款使用 Three.js 编写的 3D 海滨街机骑行网页游戏。所有角色、单车、建筑、植被与音效都由代码实时生成，不依赖外部 3D 模型或音频素材，开箱即玩。

## 游戏目标

骑上「波波船长」的小单车，沿阳光海岸公路前行 **1,600 米**，穿过椰林湾、海鸥滩和礁石港，在 4 颗爱心耗尽前冲过灯塔终点的拱门。

- **胜利**：抵达灯塔。剩余爱心和剩余鱼力会折算为额外奖励分。
- **失败**：爱心归零。撞上路障、木箱或未被震翻的螃蟹会失去 1 颗爱心，随后获得短暂无敌保护。
- **水洼**：不扣爱心，但会减速并让车把打滑；用跳跃越过更稳。

![Pelican Pedal 游戏画面](screenshots/gameplay.png)

## 核心玩法与系统

1. **吃鱼与连击**：银色小鱼补充鱼力，金色大鱼提供更多分数；连续吃鱼提升最高 `×5` 倍率。
2. **大嘴冲刺（`Shift`）**：张开大喉囊磁吸附近鱼群，直接撞碎木箱、路障和螃蟹，冲撞成功还会返还能量。
3. **车铃反制（`E`）**：戴面罩的海鸥会俯冲偷鱼。提前摇铃可在 24 米半径内吓退海鸥并爆出金鱼，同时把附近巡逻螃蟹震翻数秒。
4. **跳跃与路线选择**：跳过障碍有技巧加分，金色大鱼常出现在需要冒险的位置。

## 操作方式

| 按键 | 功能 |
| --- | --- |
| `A` / `D` 或 `←` / `→` | 左右转向 |
| `W` / `↑` | 踩踏加速 |
| `S` / `↓` | 刹车减速 |
| `Space` | 跳跃（标题页 / 结算页按空格可开始或再来一局） |
| `Shift`（按住） | 大嘴冲刺（消耗鱼力） |
| `E` | 响铃驱赶海鸥、震翻螃蟹（冷却 4.2 秒） |
| `Esc` / `P` | 暂停 / 继续 |
| `M` | 静音切换 |

- **触屏支持**：手机或窄屏下自动显示左右转向、踩踏与跳跃按钮，底部鱼力条可点击触发冲刺。
- **鼠标支持**：底部技能徽章可直接点击；也提供静音、画质、全屏和暂停按钮。

## 本地运行

环境要求：Node.js 20.19+ 或 22.12+（推荐 Node 22/24）。

```bash
npm install
npm run dev
```

默认开发服务器为 `http://localhost:3000`。也可以指定监听地址与端口：

```bash
npm run dev -- --host 0.0.0.0 --port 7100
```

### 构建与自检

```bash
npm run build     # TypeScript 类型检查 + 生成静态产物 dist/
npm run preview   # 本地预览生产构建
npm run verify    # 使用 Playwright 检查渲染、方向映射、暂停与控制台错误
```

`npm run verify` 会优先使用 Playwright 自带 Chromium，找不到时自动回退到系统 Chrome（支持 macOS / Linux），也可通过 `CHROMIUM_PATH=/path/to/chrome` 显式指定浏览器路径。

`dist/` 是纯静态站点（Vite `base: './'`），可直接部署到 GitHub Pages、Nginx 或任意静态文件服务器。仓库已内置 `.github/workflows/deploy-pages.yml`，推送到 `main` 分支即自动构建并发布到 GitHub Pages（线上地址：`https://wangjunjian.com/pelican-pedal/`）。

## 技术栈与实现要点

- **Three.js**：参数化鹈鹕与单车模型（带关节联动的腿部 IK、独立喉囊旋转、水平脚踏约束、翅膀扑动），自定义海面波浪/浪花 Shader 与渐变天空。
- **React 19 + TypeScript + Vite**：React 只负责 DOM 菜单与 HUD，固定步长循环直接驱动 Three.js 场景，避免每帧 React 重渲染。
- **InstancedMesh + 对象池**：棕榈、房屋、屋顶、护栏、岩石、遮阳伞、帆船与鱼群使用实例化渲染；障碍、粒子和粒子特效池化复用，限制热循环分配。
- **可复现随机与种子世界**：`mulberry32` PRNG 生成景观变体与障碍编排，固定步长 60 Hz。
- **Web Audio 合成音频**：双响车铃、鹈鹕叫声、吞咽、撞击、水花与轻快节奏配乐，遵循浏览器首次交互解锁策略。
- **本地存储**：`localStorage` 保存最佳分数、最快用时、累计吃鱼、静音和画质设置（带容错降级）。记录仅保存在当前浏览器，不跨设备同步；清理浏览器数据会重置。

## English Summary

**Pelican Pedal** is a browser-based 3D arcade game built with Three.js, TypeScript and React. Help Captain Bobo — a pelican in a sailor cap — pedal 1,600 meters along a sunny coastal road to the lighthouse.

- **Objective:** Reach the lighthouse before losing all 4 hearts.
- **Core loop:** Eat fish to build Pelican Power, chain pickups for a score multiplier, and unleash a "Big Bill Surge" to magnetize fish and smash obstacles. Ring the bicycle bell (`E`) to scare off fish-stealing gulls and flip nearby crabs; jump (`Space`) over barriers and puddles.
- **Procedural assets:** Every mesh, texture and sound is generated in code. No external models or audio files are required.
- **Quick start:** `npm install && npm run dev`. Production output lands in `dist/` and is ready for static hosting such as GitHub Pages.
- **Persistence:** Best score and settings use browser-local `localStorage` only.

## 开源协议

本项目基于 [MIT License](LICENSE) 开源，版权所有 © 2026 Junjian Wang。第三方库许可说明见 [CREDITS.md](CREDITS.md)。
