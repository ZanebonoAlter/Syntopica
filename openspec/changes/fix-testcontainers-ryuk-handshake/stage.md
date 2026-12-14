<!-- stage: implement -->
<!-- constraint-domains: none(测试基础设施，不属业务域) -->

# 修复 · testcontainers 容器回收生效

根因是 Ryuk 握手走 IPv6 回环被重置；固定 IPv4 主机覆盖即可恢复回收。
