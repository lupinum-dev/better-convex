import { uploadRoute } from '@lupinum/better-convex-agents'
import { createMcpServer, registerMcpRoutes } from '@lupinum/better-convex-agents/mcp'
import { httpRouter } from 'convex/server'

import { doorAuth } from '../support'
import * as agents from './agents'

const http = httpRouter()
const mcp = createMcpServer(doorAuth, { name: 'Stress', agents })
registerMcpRoutes(http, mcp)
http.route(uploadRoute(agents))
export default http
