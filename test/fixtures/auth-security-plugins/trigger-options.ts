import {
  createBetterConvexAuth,
  type AuthFunctions,
} from '@lupinum/better-convex-nuxt/better-auth/server'
import type { GenericDataModel } from 'convex/server'

declare const component: Parameters<typeof createBetterConvexAuth>[0]
declare const authFunctions: AuthFunctions

const triggers = { user: { onCreate: async () => {} } }

void createBetterConvexAuth<GenericDataModel>(component, { authFunctions, triggers })
void createBetterConvexAuth<GenericDataModel>(component, { authFunctions })
// Working apps without handlers keep compiling.
void createBetterConvexAuth<GenericDataModel>(component, { triggers: {} })
void createBetterConvexAuth<GenericDataModel>(component, { triggers: undefined })
void createBetterConvexAuth<GenericDataModel>(component, {
  authFunctions,
  triggers: {
    user: {
      onUpdate: async (ctx, user, previous) => {
        void ctx.db
        void [user.id, previous.id]
      },
    },
  },
})

// @ts-expect-error without `authFunctions` the handlers never run
void createBetterConvexAuth<GenericDataModel>(component, { triggers })
// @ts-expect-error the organization overload has the same rule
void createBetterConvexAuth<GenericDataModel>(component, { organization: {}, triggers })
