// ============================================================================
// 1. 模块导入区：引入核心地图类、UI 控件、地理几何、样式与底层运行环境工具
// ============================================================================
import assert from './style-spec/util/assert';
import {isSupported as supported} from '@mapbox/mapbox-gl-supported';
import {version} from '../package.json';
import {Map} from './ui/map';
import NavigationControl from './ui/control/navigation_control';
import GeolocateControl from './ui/control/geolocate_control';
import AttributionControl from './ui/control/attribution_control';
import ScaleControl from './ui/control/scale_control';
import FullscreenControl from './ui/control/fullscreen_control';
import IndoorControl from './ui/control/indoor_control';
import Popup from './ui/popup';
import Marker from './ui/marker';
import Style from './style/style';
import LngLat, {LngLatBounds} from './geo/lng_lat';
import Point from '@mapbox/point-geometry';
import MercatorCoordinate from './geo/mercator_coordinate';
import {Evented} from './util/evented';
import config, {setAccessToken, setBaseApiUrl, setMaxParallelImageRequests, getDracoUrl, setDracoUrl, getMeshoptUrl, setMeshoptUrl, getBuildingGenUrl, setBuildingGenUrl} from './util/config';
import {addTileProvider} from './source/tile_provider';
import {getWorkerCount, setWorkerCount} from './util/worker_pool';
import WorkerClass from './util/worker_class';
import {prewarm, clearPrewarmedResources} from './util/worker_pool_factory';
import {clearTileCache} from './util/tile_request_cache';
import {FreeCameraOptions} from './ui/free_camera';
import browser from './util/browser';
import {isMapboxHTTPCDNURL} from './util/mapbox_url';
import {setSdkInfo, setBundleDistribution} from './util/mapbox';

import type {Class} from './types/class';

// ============================================================================
// 2. 加载来源检测（遥测初始化）
// ============================================================================
// 检测当前 UMD/CSP 构建包是否由 Mapbox CDN 提供（仅用于遥测）。
// 经典脚本通过 `document.currentScript` 暴露其 URL；`typeof document`
// 保护确保该构建包在 Node/SSR 环境中仍可正常导入。
const currentScript = typeof document !== 'undefined' ? document.currentScript as HTMLScriptElement | null : null;
setBundleDistribution(currentScript && currentScript.src && isMapboxHTTPCDNURL(currentScript.src) ? 'cdn' : 'other');

// ============================================================================
// 3. TypeScript 类型重导出区（仅编译期生效，不产生运行时代码）
// ============================================================================
// 显式类型重导出
export type * from './ui/events';
export type * from './style-spec/types';
export type * from './source/source_types';
export type * from './types/deprecated-aliases';

export type {PointLike} from './types/point-like';

export type {Event, ErrorEvent} from './util/evented';
export type {GeoJSONFeature, TargetFeature} from './util/vectortile_to_geojson';
export type {InteractionEvent} from './ui/interactions';
export type {PaddingOptions} from './geo/edge_insets';
export type {RequestParameters, RequestTransformFunction, ResourceType} from './util/ajax';
export type {PerformanceStatisticsOptions, PerformanceStatistics} from './util/performance_statistics';
export type {LngLatLike, LngLatBoundsLike} from './geo/lng_lat';

export type {FeatureSelector} from './style/style';
export type {StyleImageInterface} from './style/style_image';
export type {CustomLayerInterface, CustomLayerRenderParameters} from './style/style_layer/custom_style_layer';
export type {CustomSourceInterface} from './source/custom_source';
export type {CanvasSourceSpecification} from './source/canvas_source';
export type {TileProvider, TileDataResponse} from './source/tile_provider';
export type {TileJSON} from './types/tilejson';

export type {Anchor} from './ui/anchor';
export type {PopupOptions} from './ui/popup';
export type {MarkerOptions} from './ui/marker';
export type {ScaleControlOptions} from './ui/control/scale_control';
export type {GeolocateControlOptions} from './ui/control/geolocate_control';
export type {NavigationControlOptions} from './ui/control/navigation_control';
export type {FullscreenControlOptions} from './ui/control/fullscreen_control';
export type {AttributionControlOptions} from './ui/control/attribution_control';
export type {MapOptions, IControl, ControlPosition, ControlOffset, AddControlOptions} from './ui/map';
export type {FontstackCompositing} from './style/glyph_loader';
export type {AnimationOptions, CameraOptions, EasingOptions} from './ui/camera';
export type {AnimationFrameProvider} from './ui/animation_frame_provider';

export type {
    Map,
    NavigationControl,
    GeolocateControl,
    AttributionControl,
    ScaleControl,
    FullscreenControl,
    Popup,
    Marker,
    LngLat,
    LngLatBounds,
    Point,
    MercatorCoordinate,
};

// ============================================================================
// 4. 运行时公共 API 对象（即 `import mapboxgl from 'mapbox-gl'` 的导出内容）
// ============================================================================
const exported = {
    // --- 4.1 核心类、控件、地理基础类与工具函数挂载 ---
    version,
    supported,
    setSdkInfo,
    addTileProvider,
    Map,
    NavigationControl,
    GeolocateControl,
    AttributionControl,
    ScaleControl,
    FullscreenControl,
    IndoorControl,
    Popup,
    Marker,
    Style,
    LngLat,
    LngLatBounds,
    Point,
    MercatorCoordinate,
    FreeCameraOptions,
    Evented,
    config,
    // --- 4.2 WebWorker 生命周期预热与清理 ---
    /**
     * 预初始化可在多个地图实例间共享的资源（如 WebWorker），以在部分场景下降低加载耗时。
     * 如需使用 [`mapboxgl.workerUrl`](https://docs.mapbox.com/mapbox-gl-js/api/properties/#workerurl)
     * 和 [`mapboxgl.workerCount`](https://docs.mapbox.com/mapbox-gl-js/api/properties/#workercount)，
     * 必须在调用 `prewarm()` 之前完成设置才能生效。
     *
     * 默认情况下，这些资源的生命周期由库自动管理，在首次创建 `Map` 时按需延迟初始化。
     * 调用 `prewarm()` 会提前创建这些资源，并确保在页面上最后一个 `Map` 被移除时不会清理它们，
     * 从而供后续新建的 `Map` 实例复用。如需手动释放，可调用
     * [`mapboxgl.clearPrewarmedResources()`](https://docs.mapbox.com/mapbox-gl-js/api/properties/#clearprewarmedresources)
     *（仅当页面保持活跃但不再使用任何地图时才需要调用）。
     * `prewarm()` 是幂等的，内置了防重复执行保护，且所有资源均同步分配。
     *
     * 该方法特别适用于单页应用（SPA）中用户在多个视图间频繁切换、导致 `Map` 实例反复创建和销毁的场景。
     *
     * @function prewarm
     * @example
     * mapboxgl.prewarm();
     */
    prewarm,
    /**
     * 清理此前通过 [`mapboxgl.prewarm()`](https://docs.mapbox.com/mapbox-gl-js/api/properties/#prewarm) 创建的资源。
     * 通常无需调用此方法；仅当你预期用户在应用后续流程中不会再回到地图视图时才应调用。
     *
     * @function clearPrewarmedResources
     * @example
     * mapboxgl.clearPrewarmedResources();
     */
    clearPrewarmedResources,

    // --- 4.3 全局配置的 getter/setter 与存储管理 ---
    /**
     * 获取和设置地图的 [access token](https://www.mapbox.com/help/define-access-token/)。
     *
     * @var {string} accessToken
     * @returns {string} 当前设置的 access token。
     * @example
     * mapboxgl.accessToken = myAccessToken;
     * @see [示例：显示地图](https://www.mapbox.com/mapbox-gl-js/example/simple-map/)
     */
    get accessToken(): string | null | undefined {
        return config.ACCESS_TOKEN;
    },

    set accessToken(token: string | null | undefined) {
        setAccessToken(token!);
    },

    /**
     * 获取和设置地图请求瓦片、样式、雪碧图（sprites）和字形（glyphs）的默认 API URL。
     *
     * @var {string} baseApiUrl
     * @returns {string} 当前的基础 API URL。
     * @example
     * mapboxgl.baseApiUrl = 'https://api.mapbox.com';
     */
    get baseApiUrl(): string | null | undefined {
        return config.API_URL;
    },

    set baseApiUrl(url: string | null | undefined) {
        setBaseApiUrl(url!);
    },

    /**
     * 获取和设置页面中 Mapbox GL JS 地图实例化的 Web Worker 数量。
     * 默认值为 2。
     * 请务必在创建任何地图实例之前设置此属性，否则不会生效。
     *
     * @var {string} workerCount
     * @returns {number} 当前配置的 Worker 数量。
     * @example
     * mapboxgl.workerCount = 4;
     */
    get workerCount(): number {
        return getWorkerCount();
    },

    set workerCount(count: number) {
        setWorkerCount(count);
    },

    /**
     * 获取和设置并行加载图片（栅格瓦片、雪碧图、图标）的最大请求数。
     * 默认值为 16。该值没有上限，但并发数会影响以栅格图层为主的地图性能。
     *
     * @var {string} maxParallelImageRequests
     * @returns {number} 当前配置的并行图片请求数。
     * @example
     * mapboxgl.maxParallelImageRequests = 10;
     */
    get maxParallelImageRequests(): number {
        return config.MAX_PARALLEL_IMAGE_REQUESTS;
    },

    set maxParallelImageRequests(numRequests: number) {
        setMaxParallelImageRequests(numRequests);
    },

    /**
     * 清除本库使用的浏览器存储。调用该方法会清空由本库管理的 Mapbox 瓦片缓存。
     * 在某些情况下，浏览器自身仍可能保留部分瓦片缓存。
     *
     * 此 API 适用于支持并启用了 [`Cache` API](https://developer.mozilla.org/en-US/docs/Web/API/Cache)
     * 的浏览器，包括通过 `https://` 访问的所有主流浏览器（Internet Explorer 和 Edge Mobile 除外）。
     *
     * 在不支持的浏览器或环境（如隐私/无痕模式）中调用时，回调函数会收到一个 error 参数。
     *
     * @function clearStorage
     * @param {Function} callback 发生错误时调用，并传入 error 参数。
     * @example
     * mapboxgl.clearStorage();
     */
    clearStorage(callback?: (err?: Error | null) => void) {
        clearTileCache(callback);
    },
    /**
     * 提供从自托管 URL 加载 mapbox-gl WebWorker 构建包的接口。
     * 只需设置一次，且必须在调用 `new mapboxgl.Map(..)` 之前完成设置。
     * 适用于站点运行在严格 CSP（内容安全策略）环境下、不允许从默认的 [`Blob` URL](https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL)
     * 加载 JavaScript 代码的场景。
     *
     * 更多详情请参阅 [CSP Directives](https://docs.mapbox.com/mapbox-gl-js/guides/browsers/#csp-directives) 文档。
     *
     * @var {string} workerUrl
     * @returns {string} 托管 mapbox-gl WebWorker JavaScript 构建包的 URL。
     * @example
     * <script src='https://api.mapbox.com/mapbox-gl-js/v2.3.1/mapbox-gl-csp.js'></script>
     * <script>
     * mapboxgl.workerUrl = "https://api.mapbox.com/mapbox-gl-js/v2.3.1/mapbox-gl-csp-worker.js";
     * ...
     * </script>
     */
    get workerUrl(): string {
        return WorkerClass.workerUrl;
    },

    set workerUrl(url: string) {
        WorkerClass.workerUrl = url;
    },

    /**
     * 为外部模块打包工具（如 Webpack 或 Rollup）提供接口，以便将 mapbox-gl 的 WebWorker
     * 打包为独立类并集成到本库中。
     *
     * 优先级高于 `mapboxgl.workerUrl`。
     *
     * @var {Object} workerClass
     * @returns {Object | null} 实现了 `Worker` 接口的类。
     * @example
     * import mapboxgl from 'mapbox-gl/dist/mapbox-gl-csp';
     * import MapboxGLWorker from 'mapbox-gl/dist/mapbox-gl-csp-worker';
     *
     * mapboxgl.workerClass = MapboxGLWorker;
     */
    get workerClass(): Class<Worker> {
        return WorkerClass.workerClass!;
    },

    set workerClass(klass: Class<Worker>) {
        WorkerClass.workerClass = klass;
    },

    /**
     * 提供从自托管 URL 加载 Draco 解码库（draco_decoder_gltf.wasm v1.5.6）的接口。
     * 只需设置一次，且必须在调用 `new mapboxgl.Map(..)` 之前完成设置。
     * 适用于站点运行在严格 CSP（内容安全策略）环境下、不允许从默认的 [`Blob` URL](https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL)
     * 加载 JavaScript 代码的场景。
     *
     * 更多详情请参阅 [CSP Directives](https://docs.mapbox.com/mapbox-gl-js/guides/browsers/#csp-directives) 文档。
     *
     * @var {string} dracoUrl
     * @returns {string} 托管 Google Draco 解码库（`draco_wasm_wrapper_gltf.js` 和 `draco_decoder_gltf.wasm`）的 URL。
     * @example
     * <script src='https://api.mapbox.com/mapbox-gl-js/v3.0.0/mapbox-gl.js'></script>
     * <script>
     * mapboxgl.dracoUrl = "https://www.gstatic.com/draco/versioned/decoders/1.5.6/draco_decoder_gltf.wasm";
     * ...
     * </script>
     */
    get dracoUrl(): string {
        return getDracoUrl();
    },

    set dracoUrl(url: string) {
        setDracoUrl(url);
    },

    /**
     * 获取和设置 Meshopt 解码器 WASM 模块的 URL。
     * 默认相对于 [`baseApiUrl`](https://docs.mapbox.com/mapbox-gl-js/api/properties/#baseapiurl)
     * 从 Mapbox API CDN 加载。
     * 在环境支持时会自动选择 SIMD 优化版本。
     *
     * @var {string} meshoptUrl
     * @returns {string} 当前的 Meshopt WASM URL。
     */
    get meshoptUrl(): string {
        return getMeshoptUrl();
    },

    set meshoptUrl(url: string) {
        setMeshoptUrl(url);
    },

    /**
     * 获取和设置建筑生成 WASM 模块（building_gen.wasm）的 URL。
     * 默认相对于 [`baseApiUrl`](https://docs.mapbox.com/mapbox-gl-js/api/properties/#baseapiurl)
     * 从 Mapbox API CDN 加载。
     *
     * @var {string} buildingGenUrl
     * @returns {string} 当前的建筑生成 WASM URL。
     */
    get buildingGenUrl(): string {
        return getBuildingGenUrl();
    },

    set buildingGenUrl(url: string) {
        setBuildingGenUrl(url);
    },

    // --- 4.4 内部动画时钟接管（常用于视频导出或确定性测试） ---
    /**
     * 设置 Mapbox GL JS 内部用于所有动画的时间戳，适用于基于 Mapbox GL JS 生成视频的场景。
     *
     * @var {number} time
     */
    setNow: browser.setNow,

    /**
     * 恢复内部动画计时，使其重新跟随正常的系统时间（`performance.now()`）。
     */
    restoreNow: browser.restoreNow
};

// ============================================================================
// 5. 补充 JSDoc 文档注释与默认导出
// ============================================================================
/**
 * 获取当前使用的 Mapbox GL JS 版本号（与 `package.json`、`CHANGELOG.md` 和 GitHub release 中的版本一致）。
 *
 * @var {string} version
 * @example
 * console.log(`Mapbox GL JS v${mapboxgl.version}`);
 */

/**
 * 检测当前浏览器是否[支持 Mapbox GL JS](https://www.mapbox.com/help/mapbox-browser-support/#mapbox-gl-js)。
 *
 * @function supported
 * @param {Object} [options]
 * @param {boolean} [options.failIfMajorPerformanceCaveat=false] 如果设为 `true`，
 * 当 Mapbox GL JS 的性能预期会显著低于正常水平时（例如使用软件 WebGL 渲染器），该方法将返回 `false`。
 * @returns {boolean}
 * @example
 * // 如果浏览器不支持 Mapbox GL，则弹出提示
 * if (!mapboxgl.supported()) {
 *     alert('Your browser does not support Mapbox GL');
 * }
 * @see [示例：检查浏览器支持情况](https://www.mapbox.com/mapbox-gl-js/example/check-for-support/)
 */

export default exported;

// ============================================================================
// 6. 构建期金丝雀断言（Canary Assert）
// ============================================================================
// canary assert：用于确认生产构建中已移除 assert 断言
assert(true, 'canary assert');
