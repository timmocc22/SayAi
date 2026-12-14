# SayAi 大型企业级多模块 Kotlin + Spring Boot 服务端

本工程位于 `apps/api-spring`，采用 Kotlin 2.1 与 Spring Boot 3.4 构建大型企业生产级 Maven 多模块分层及读写计算进程分离架构。系统在保持原有工作室前端接口契约（`/api/**` 与 `/files/**`）完全兼容的前提下，提供多用户账号体系、多工作空间角色权限隔离、PostgreSQL 数据库版本迁移、第三方供应商密钥 AES-256-GCM 认证加密存储，以及基于 Redis 的缓存、分布式互斥锁与跨进程实时事件广播。

## 模块划分与单向依赖约束

父工程 [pom.xml](file:///Users/yanjiachuan/Desktop/SayAi/apps/api-spring/pom.xml) 通过 `<dependencyManagement>` 统一管理全部内部子模块与第三方依赖版本，并统一配置 `kotlin-maven-plugin` 与 `kotlin-maven-allopen`（Spring 编译期自动开放代理类插件）。业务代码按职责划分为六个纯 Kotlin 子模块，借助 Maven 编译期依赖方向阻止跨层反向调用：

1. `sayai-common`（[pom.xml](file:///Users/yanjiachuan/Desktop/SayAi/apps/api-spring/sayai-common/pom.xml)）：公共基础模块，包含统一业务异常、多租户线程上下文、AES-256-GCM 密钥加解密组件，以及缓存、分布式锁、文件存储与事件总线的抽象接口，不依赖任何具体业务表或外部中间件驱动。
2. `sayai-domain`（[pom.xml](file:///Users/yanjiachuan/Desktop/SayAi/apps/api-spring/sayai-domain/pom.xml)）：核心领域模块，依赖 `sayai-common`，定义 16 张数据库表实体、领域常量、前后端交互数据类（Kotlin `data class`）、实体转视图扩展函数以及第三方视频供应商适配器协议接口。
3. `sayai-infrastructure`（[pom.xml](file:///Users/yanjiachuan/Desktop/SayAi/apps/api-spring/sayai-infrastructure/pom.xml)）：基础设施实现模块，依赖 `sayai-domain`，承载 MyBatis-Plus 数据库 Mapper、Flyway 数据库迁移脚本、Redis 分布式锁与发布订阅实现、本地文件存储实现、`ffmpeg` 音视频处理引擎以及四家视频供应商与多模态接口的 HTTP 协议实现。
4. `sayai-application`（[pom.xml](file:///Users/yanjiachuan/Desktop/SayAi/apps/api-spring/sayai-application/pom.xml)）：应用业务编排模块，依赖 `sayai-domain` 与 `sayai-infrastructure`，通过 `@Transactional` 控制业务用例的数据库事务边界，并封装异步任务调度状态机。
5. `sayai-web-api`（[pom.xml](file:///Users/yanjiachuan/Desktop/SayAi/apps/api-spring/sayai-web-api/pom.xml)）：对外 HTTP 接口启动模块（独立打包为可执行 JAR），依赖 `sayai-application`，包含全部 REST 控制器、Spring Security 无状态 JWT 过滤器链、SSE 实时连接注册表与 OpenAPI 在线接口文档。
6. `sayai-worker`（[pom.xml](file:///Users/yanjiachuan/Desktop/SayAi/apps/api-spring/sayai-worker/pom.xml)）：后台异步计算启动模块（独立打包为不启动 Web 服务器的后台可执行 JAR），依赖 `sayai-application`，不包含任何 Web 控制器与安全过滤器链，专职执行异步视频任务状态轮询与高 CPU 消耗的 `ffmpeg` 混流渲染，支持独立部署至多台计算节点横向扩容。

## 编译、测试与运行方式

工程内置 Maven Wrapper（`./mvnw`），本机只需安装 Java 17 或更高版本即可直接编译 Kotlin 源码并运行测试。

### 1. 全量编译、多模块集成测试与打包

```bash
cd apps/api-spring
./mvnw clean package
```

执行完成后，构建流程会依次编译六个 Kotlin 子模块，运行 `sayai-web-api` 端到端多租户安全与音视频渲染集成测试以及 `sayai-worker` 独立后台容器消费测试，并在以下路径产出两个可独立部署的可执行 JAR 包：

- `sayai-web-api/target/sayai-web-api-1.0.0.jar`
- `sayai-worker/target/sayai-worker-1.0.0.jar`

### 2. 生产级双进程分离部署模式（PostgreSQL + Redis + 独立 API 与 Worker）

先在仓库根目录通过 [docker-compose.yml](file:///Users/yanjiachuan/Desktop/SayAi/docker-compose.yml) 启动 PostgreSQL 16 与 Redis 7 容器，再分别启动对外 API 接入节点（生产配置关闭 API 进程内置的任务轮询）与后台 Worker 计算节点：

```bash
docker compose up -d

# 终端一：启动对外 Web API 接入节点（监听 8787 端口）
java -jar apps/api-spring/sayai-web-api/target/sayai-web-api-1.0.0.jar --spring.profiles.active=prod

# 终端二：启动一个或多个后台 Worker 渲染计算节点（不监听 HTTP 端口，通过 Redis 分布式锁抢占任务并通过 Redis 频道将进度推回 API 节点）
java -jar apps/api-spring/sayai-worker/target/sayai-worker-1.0.0.jar
```

### 3. 本地开发快速联调模式

若在本地开发阶段希望由单个进程同时提供 HTTP 接口与后台任务调度，无需预先启动外部 PostgreSQL 与 Redis，可在仓库根目录运行：

```bash
pnpm dev:spring:local
```

若本机已启动 PostgreSQL 与 Redis，可运行 `pnpm dev:spring` 启动 API 节点，或运行 `pnpm dev:spring:worker` 启动独立计算节点。服务启动后访问 `http://127.0.0.1:8787/swagger-ui.html` 即可打开在线接口文档调试多用户注册、登录与工作室业务接口。
