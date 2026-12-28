import { betterAuth } from 'better-auth/minimal'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { drizzle } from 'drizzle-orm/d1'
import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

export interface Env {
  DB: D1Database
  BETTER_AUTH_SECRET: string
  DEFAULT_FEED?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
}

const timestamp = () => integer({ mode: 'timestamp_ms' })
const common = () => ({
  id: text().primaryKey(),
  createdAt: timestamp().notNull(),
  updatedAt: timestamp().notNull(),
})
const schema = {
  user: sqliteTable('user', {
    ...common(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: integer({ mode: 'boolean' }).notNull(),
    image: text(),
  }),
  account: sqliteTable('account', {
    ...common(),
    userId: text().notNull(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    password: text(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp(),
    refreshTokenExpiresAt: timestamp(),
    scope: text(),
  }),
  session: sqliteTable('session', {
    ...common(),
    userId: text().notNull(),
    token: text().unique().notNull(),
    expiresAt: timestamp().notNull(),
    ipAddress: text(),
    userAgent: text(),
  }),
  verification: sqliteTable('verification', {
    ...common(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp().notNull(),
  }),
  rateLimit: sqliteTable('rateLimit', {
    id: text().primaryKey(),
    key: text().unique().notNull(),
    count: integer().notNull(),
    lastRequest: integer().notNull(),
  }),
}

export function auth(env: Env, origin: string) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32)
    throw new Error('Configure BETTER_AUTH_SECRET')
  const github =
    env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
      ? { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }
      : undefined
  return betterAuth({
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', schema }),
    emailAndPassword: { enabled: !github, minPasswordLength: 10, maxPasswordLength: 128 },
    socialProviders: github ? { github } : {},
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 45 },
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    telemetry: { enabled: false },
  })
}
