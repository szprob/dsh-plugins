/**
 * 积分总览 bundle 的 Host 半边。
 *
 * 纯浏览器面板：数据由 client.js 同源 fetch 三家 connect 插件的 /usage 接口，
 * Host 侧不需要任何行为，这个文件只给 Loader 一个可启用条目。
 */

/** Host 插件主体：无 Host 侧行为。 */
export function apply() {}
