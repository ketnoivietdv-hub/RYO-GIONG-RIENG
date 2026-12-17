/**
 * Vercel/Grok Build Node preset looks for server.mjs (and package.json "main").
 * Same process as `npm start` / `node local.mjs`.
 */
import { start } from './local.mjs'
start().catch(e => {
  console.error(e.code==='ENOENT'?'Thiếu bản dựng. Kiểm tra van-phong/dist/server/index.js và shipper/dist/server/index.js.':e.message)
  process.exitCode=1
})
