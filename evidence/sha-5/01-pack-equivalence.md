# SHA-5 基线证据 · 阶段 1（fork 与在用版本同源）

## 打包产物与 npm 发布版本逐字节一致

在 `D:\Inbox\deep-ptc-fusion` 执行：

```
node npm-cli.js pack --ignore-scripts --pack-destination build
```

结果（本地）：

- filename: `dsh-deep-ptc-mode-2.8.8.tgz`
- shasum: `62740f8922d13662dbba386dd23137ec4574a3e8`
- integrity: `sha512-6qLYdBPURGM7SPUhZFLHkFmYAuUdXIl3C1OKut0qtZEB2lXeBrn5aWIjSyNcueiEPhEU3Yf/7Zk0kVU0v/DNIQ==`
- total files: 206；package size 832.2 kB；unpacked 2.4 MB

npm registry `dsh-deep-ptc-mode@2.8.8` 的 dist：

- shasum: `62740f8922d13662dbba386dd23137ec4574a3e8`
- integrity: `sha512-6qLYdBPURGM7SPUhZFLHkFmYAuUdXIl3C1OKut0qtZEB2lXeBrn5aWIjSyNcueiEPhEU3Yf/7Zk0kVU0v/DNIQ==`
- fileCount: 206

结论：`fusion` 分支在 `cdaeeb2`(v2.8.8) 上的源码树，打包后与在用 profile 所装发布包**完全一致**。基线行为等价的前提成立。
