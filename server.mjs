/**
 * Vercel/Grok Build Node preset looks for server.mjs (and package.json "main").
 * Same process as `npm start` / `node local.mjs`. Default export is the Node
 * (req, res) handler so a function invocation still serves the demo.
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getIdentity, requireIdentity } from './cursor/identity.js'
import handler, { start } from './local.mjs'
export { getIdentity, requireIdentity }

export default handler

const here = fileURLToPath(import.meta.url)
if (!process.argv[1] || resolve(process.argv[1])===here || process.env.PORT || process.env.VERCEL) {
  start().catch(e => {
    console.error(e.code==='ENOENT'?'Thiếu bản dựng. Kiểm tra van-phong/dist/server/index.js và shipper/dist/server/index.js.':e.message)
    process.exitCode=1
  })
}
