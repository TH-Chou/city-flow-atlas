# New York in Motion · City Flow Atlas

纽约黄牌出租车的交互式流向地图。主页汇总 2024 年 7 月和 2026 年 9 月的 6,571,734 趟有效出发，覆盖 61 个实际观测日。点选地点、行政区矩阵或时间窗，地图、热度、小时分布、日历和路线明细都使用同一组筛选。[打开 City Flow Atlas](https://th-chou.github.io/city-flow-atlas/)

## 探索行程

- **Flow map** 的线连接实际上下车分区，箭头和光点指向目的地。图上显示高流量路线、各行政区对的代表路线和各起点的主要去向。右下角 OD 矩阵统计全部符合条件的行程，包含同分区行程。Bundled 和 Flow bands 可随时切换。
- **Temporal profile** 显示 1,464 个观测小时，按纽约当地时间排列。曲线在两段采集期之间断开。拖动或使用 From、To 选取时段，日历中的 Peak day 定位当前筛选下最忙的一天，All dates 恢复全部日期。
- **Journey analysis** 显示所选行程的小时占比、平均时长和平均计价器车费。均值以行程数加权，全市参考使用相同时钟。Route ledger 可按趟数、时长和票价排序并导出 CSV。**Connections** 提供往来分区排行和同区、行政区内跨区、跨行政区行程占比。
- **Weekends vs weekdays** 将 16 个周末日和 43 个常规工作日分别按天平均。两个法定节假日从常规工作日中剔除。**July 4 vs Thursdays** 比较 2024 年 7 月 4 日与 7 月 11、18、25 日的日均值。Field studies 可直接打开西切尔西 22–24 时案例，独立日 109 趟、普通周四日均 258 趟，差值为 −149 趟/日。[独立日对照](https://th-chou.github.io/city-flow-atlas/?compare=holiday) · [纽约市活动公告](https://www.nyc.gov/assets/cecm/downloads/pdf/2024-july-4-street-closures-info.pdf)
- **Pause tour** 暂停地点巡览。**Pause motion** 暂停装饰动效，系统的减少动态效果设置也会生效。Play day 按小时播放筛选结果，Full screen 放大地图，移动端通过 Map 和 Filters & charts 切换视图。

## 数据口径

| 来源月 | 原始记录 | 有效出发 | 来源月内到达 |
|---|---:|---:|---:|
| 2024 年 7 月 | 3,076,903 | 2,934,025 | 2,933,246 |
| 2026 年 9 月 | 3,876,044 | 3,637,709 | 3,636,300 |
| 合计 | 6,952,947 | 6,571,734 | 6,569,546 |

保留当月上车、两端属于纽约五区、时长大于零且不超过 24 小时、里程和计价器车费均为正的记录。到达统计限于上述样本中当月到达的行程。地图连线表示分区间的起讫关系，TLC 记录仅提供起讫分区。边界文件缺少 57、104、105 的独立多边形，统计仍计入这些分区。[NYC TLC 月度数据与字段字典](https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page) · [纽约市分区几何](https://data.cityofnewyork.us/resource/8meu-9t5y.geojson) · [Minard 数据](https://friendly.github.io/HistData/reference/Minard.html)

## 运行与验证

使用 Node.js 22.12 或更新版本。仓库包含浏览器所需的聚合数据，安装依赖后可离线运行。

```sh
npm ci
npm run dev -- --port 4176 --strictPort
npm run verify
```

TypeScript、D3 和 Web Worker 负责交互与筛选。Worker 从两个来源读取同口径的小时与分区索引，累计全部路线后再排序，按需加载总美分和总秒数。验证脚本对生产版 Worker 检查全市总量、各月与跨时段筛选、小时参考、周末日均和独立日案例，并覆盖两种 gzip 传输方式。

## 复算与发布

如需重新生成数据，将 TLC 的两个 Parquet 原件、taxi_zone_lookup.csv 放入仓库上一级的 data 目录。重建七月共用地理图层还需 nyc_taxi_zones.geojson 与 Minard.troops.csv。安装 pyarrow、pandas、numpy、matplotlib 后执行以下命令。[七月 Parquet](https://d37ci6vzurychx.cloudfront.net/trip-data/yellow_tripdata_2024-07.parquet) · [九月 Parquet](https://d37ci6vzurychx.cloudfront.net/trip-data/yellow_tripdata_2026-09.parquet) · [分区对照表](https://d37ci6vzurychx.cloudfront.net/misc/taxi_zone_lookup.csv)

```sh
for month in 2024-07 2026-09; do
  python3 scripts/prepare.py --month "$month"
  python3 scripts/journey_metrics.py --month "$month"
done
```

GitHub Pages 从 gh-pages 分支的根目录提供网站。使用以下命令构建对应站点路径的静态文件，然后将 dist 的内容和 .nojekyll 发布到该分支。

```sh
npm run build -- --base=/city-flow-atlas/
```
