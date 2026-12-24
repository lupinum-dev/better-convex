/*
 * Adapted from get-convex/better-auth at
 * c628916b451a6b4cff0f5464f134475464b1a6da (Apache-2.0).
 * Rewritten to retain logical IDs, canonical nullability, explicit indexes,
 * ordered compound indexes, and a deterministic adapter metadata descriptor.
 */
import type { BetterAuthDBSchema, DBFieldAttribute, DBTableIndex } from 'better-auth/db'

import {
  fingerprintAuthSchemaModels,
  type AuthFieldKind,
  type AuthFieldMetadata,
  type AuthIndexMetadata,
  type AuthModelMetadata,
  type AuthSchemaMetadata,
} from './metadata'

export interface GeneratedAuthSchemaArtifacts {
  metadata: AuthSchemaMetadata
  metadataCode: string
  schemaCode: string
}

interface AuthIndexDeclaration {
  fields: readonly string[]
  name?: string
  unique?: true
}

const sessionGenerationFields = {
  session: {
    bcnAssuranceGeneration: {
      type: 'number',
      required: true,
      defaultValue: 0,
      input: false,
      returned: false,
    },
  },
  user: {
    bcnSecurityGeneration: {
      type: 'number',
      required: true,
      defaultValue: 0,
      input: false,
      returned: false,
    },
  },
} as const satisfies Record<'session' | 'user', Record<string, DBFieldAttribute>>

function withSessionGenerationFields(tables: BetterAuthDBSchema): BetterAuthDBSchema {
  return Object.fromEntries(
    Object.entries(tables).map(([name, table]) => {
      if (name === 'oauthRefreshToken') {
        if (table.fields.bcnConsentId) throw new Error('AUTH_SCHEMA_OAUTH_CONSENT_FIELD_RESERVED')
        return [
          name,
          {
            ...table,
            fields: {
              ...table.fields,
              bcnConsentId: { type: 'string', required: false, input: false, returned: false },
            },
          },
        ]
      }
      if (name !== 'user' && name !== 'session') return [name, table]
      for (const [fieldName, expected] of Object.entries(sessionGenerationFields[name])) {
        const configured = table.fields[fieldName]
        if (
          configured &&
          (configured.type !== expected.type ||
            configured.required !== expected.required ||
            configured.defaultValue !== expected.defaultValue ||
            configured.input !== expected.input ||
            configured.returned !== expected.returned ||
            configured.fieldName !== undefined ||
            configured.references !== undefined ||
            configured.unique === true)
        ) {
          throw new Error(`AUTH_SCHEMA_SESSION_GENERATION_FIELD_RESERVED:${name}.${fieldName}`)
        }
      }
      return [name, { ...table, fields: { ...table.fields, ...sessionGenerationFields[name] } }]
    }),
  )
}

const explicitIndexes: Readonly<Record<string, readonly AuthIndexDeclaration[]>> = {
  // Better Auth identifies an account by (providerId, accountId) and rejects
  // duplicates on read; the component enforces that identity on every write.
  account: [{ fields: ['providerId', 'accountId'], unique: true }],
  invitation: [
    { fields: ['email', 'organizationId', 'status'] },
    { fields: ['organizationId', 'status', 'createdAt'] },
  ],
  member: [{ fields: ['organizationId', 'userId'], unique: true }],
  // The OAuth provider (1.7.10+) pages one user's consents for a client by id
  // to find the consent without a reference. It asks for a second page (an
  // offset the adapter refuses) only after 100 consents with a reference, and
  // this library never sets `consentReferenceId`.
  oauthConsent: [
    { fields: ['clientId', 'userId'] },
    { fields: ['clientId', 'userId', 'id'] },
    { fields: ['userId', 'createdAt'] },
  ],
  // Refresh-family invalidation selects one (client, user) pair; each new row
  // deletes a batch of expired ones.
  oauthRefreshToken: [{ fields: ['clientId', 'userId'] }, { fields: ['expiresAt'] }],
  rateLimit: [{ fields: ['key'] }, { fields: ['lastRequest'] }],
  session: [{ fields: ['expiresAt'] }, { fields: ['userId', 'expiresAt'] }],
  teamMember: [{ fields: ['teamId', 'userId'], unique: true }],
  verification: [
    { fields: ['expiresAt'] },
    { fields: ['identifier'] },
    { fields: ['identifier', 'createdAt'] },
  ],
}
/**
 * Columns an earlier release wrote that Better Auth no longer defines, by
 * logical model. Each stays in the Convex schema as an optional column so the
 * rows that carry it still validate when the new schema is pushed. It is not
 * adapter metadata: the adapter never writes, reads, filters, selects or
 * indexes it, and Better Auth never sees it.
 */
const legacyFields: Readonly<Record<string, Readonly<Record<string, AuthFieldKind>>>> = {
  // Better Auth 1.7.0-1.7.2 (every Better Convex 1.0.0-beta release) stored a
  // required account `issuer` and keyed accounts by (issuer, accountId); 1.7.3+
  // keys them by (providerId, accountId) again. Remove this entry only together
  // with a future versioned component migration that unsets `issuer` on every
  // account row; before that, removing it makes the schema push fail on beta data.
  account: { issuer: 'string' },
}

/**
 * Columns a later major release will write, by logical model. 1.x never writes
 * or reads them; they are declared now because Convex refuses a schema that
 * lacks a column stored rows contain, so without them that release could not be
 * rolled back. In the metadata they are `legacyFields`: same rules, other reason.
 */
const reservedFields: Readonly<Record<string, Readonly<Record<string, AuthFieldKind>>>> = {
  // 2.0 stores the user's `bcnSecurityGeneration` at the moment of consent.
  oauthConsent: { bcnSecurityGeneration: 'number' },
}

/**
 * Component-owned fields added after the 1.0.0 betas, by logical model. Beta
 * rows lack them, so each is an optional Convex column: the schema push accepts
 * those rows, and the adapter writes the field on every new row. Code that
 * reads the field must deny a row without it.
 */
const postBetaFields: Readonly<Record<string, readonly string[]>> = {
  // Beta refresh tokens have no consent binding; refresh admission denies them.
  oauthRefreshToken: ['bcnConsentId'],
}

function physicalFieldName(logicalName: string, field: DBFieldAttribute): string {
  return field.fieldName ?? logicalName
}

function fieldKind(field: DBFieldAttribute): AuthFieldKind {
  const kind = field.type as AuthFieldKind
  if (
    kind !== 'string' &&
    kind !== 'number' &&
    kind !== 'boolean' &&
    kind !== 'date' &&
    kind !== 'json' &&
    kind !== 'string[]' &&
    kind !== 'number[]'
  ) {
    throw new Error(`AUTH_SCHEMA_UNSUPPORTED_FIELD_TYPE:${String(field.type)}`)
  }
  return kind
}

function validatorForKind(kind: AuthFieldKind): string {
  switch (kind) {
    case 'string':
    case 'json':
      return 'v.string()'
    case 'number':
    case 'date':
      return 'v.number()'
    case 'boolean':
      return 'v.boolean()'
    case 'string[]':
      return 'v.array(v.string())'
    case 'number[]':
      return 'v.array(v.number())'
  }
}

function descriptorFor(fields: readonly string[]): string {
  if (fields.length === 0) throw new Error('AUTH_SCHEMA_EMPTY_INDEX')
  return fields.join('_')
}

function buildIndexes(
  logicalModelName: string,
  fields: Readonly<Record<string, AuthFieldMetadata>>,
  tableIndexes: readonly DBTableIndex[],
): AuthIndexMetadata[] {
  const indexes: AuthIndexMetadata[] = []
  const seenDescriptors = new Set<string>()
  const indexesByFields = new Map<string, AuthIndexMetadata>()

  const add = (logicalFields: readonly string[], unique = false, name?: string) => {
    const physicalFields = logicalFields.map((logicalField) => {
      const field = Object.values(fields).find(
        (candidate) => candidate.logicalName === logicalField,
      )
      if (!field)
        throw new Error(`AUTH_SCHEMA_INDEX_UNKNOWN_FIELD:${logicalModelName}.${logicalField}`)
      return field.physicalName
    })
    const fieldKey = JSON.stringify(physicalFields)
    const existing = indexesByFields.get(fieldKey)
    if (existing) {
      if (unique) existing.unique = true
      return
    }
    const descriptor = name ?? descriptorFor(physicalFields)
    if (seenDescriptors.has(descriptor)) {
      throw new Error(`AUTH_SCHEMA_INDEX_NAME_COLLISION:${logicalModelName}.${descriptor}`)
    }
    seenDescriptors.add(descriptor)
    const index: AuthIndexMetadata = {
      descriptor,
      fields: physicalFields,
      ...(unique ? { unique: true } : {}),
    }
    indexesByFields.set(fieldKey, index)
    indexes.push(index)
  }

  add(['id'], true)
  for (const declared of tableIndexes) {
    add(declared.fields, declared.unique === true, declared.name)
  }
  for (const declared of explicitIndexes[logicalModelName] ?? []) {
    add(declared.fields, declared.unique === true, declared.name)
  }
  for (const field of Object.values(fields)) {
    if (
      field.indexed ||
      field.unique ||
      field.reference ||
      field.sortable ||
      field.physicalName === 'createdAt'
    ) {
      add([field.logicalName], field.unique)
    }
  }
  return indexes
}

function buildMetadata(tables: BetterAuthDBSchema): AuthSchemaMetadata {
  const models: Record<string, AuthModelMetadata> = {}
  const tableByPhysicalName = new Map(
    Object.values(tables).map((table) => [table.modelName, table] as const),
  )
  for (const [logicalModelName, table] of Object.entries(tables)) {
    const physicalModelName = table.modelName
    if (models[physicalModelName]) {
      throw new Error(`AUTH_SCHEMA_DUPLICATE_MODEL:${physicalModelName}`)
    }

    const fields: Record<string, AuthFieldMetadata> = {
      id: {
        logicalName: 'id',
        physicalName: 'id',
        kind: 'string',
        nullable: false,
        indexed: true,
        // The stable key Better Auth pages by; every model already indexes it.
        sortable: true,
        unique: true,
        updatable: false,
      },
    }

    for (const [logicalFieldName, rawField] of Object.entries(table.fields)) {
      if (logicalFieldName === 'id') continue
      const field = rawField as DBFieldAttribute
      const physicalName = physicalFieldName(logicalFieldName, field)
      if (fields[physicalName]) {
        throw new Error(`AUTH_SCHEMA_DUPLICATE_FIELD:${physicalModelName}.${physicalName}`)
      }
      let reference: AuthFieldMetadata['reference']
      if (field.references) {
        const referencedTable = tableByPhysicalName.get(field.references.model)
        if (!referencedTable) {
          throw new Error(
            `AUTH_SCHEMA_REFERENCE_MODEL_UNKNOWN:${physicalModelName}.${physicalName}`,
          )
        }
        const referencedRawField =
          field.references.field === 'id'
            ? undefined
            : (referencedTable.fields[field.references.field] as DBFieldAttribute | undefined)
        if (field.references.field !== 'id' && !referencedRawField) {
          throw new Error(
            `AUTH_SCHEMA_REFERENCE_FIELD_UNKNOWN:${physicalModelName}.${physicalName}`,
          )
        }
        const onDelete = field.references.onDelete ?? 'cascade'
        if (onDelete === 'set default' || onDelete === 'no action') {
          throw new Error(
            `AUTH_SCHEMA_REFERENCE_DELETE_UNSUPPORTED:${physicalModelName}.${physicalName}:${onDelete}`,
          )
        }
        if (onDelete === 'set null' && field.required === true) {
          throw new Error(
            `AUTH_SCHEMA_REFERENCE_SET_NULL_REQUIRED:${physicalModelName}.${physicalName}`,
          )
        }
        reference = {
          model: referencedTable.modelName,
          field:
            field.references.field === 'id'
              ? 'id'
              : physicalFieldName(field.references.field, referencedRawField!),
          onDelete,
        }
      }
      fields[physicalName] = {
        logicalName: logicalFieldName,
        physicalName,
        kind: fieldKind(field),
        nullable: field.required !== true,
        indexed: field.index === true,
        sortable: field.sortable === true,
        unique: field.unique === true,
        updatable: !(
          logicalModelName === 'oauthRefreshToken' && logicalFieldName === 'bcnConsentId'
        ),
        ...(postBetaFields[logicalModelName]?.includes(logicalFieldName)
          ? { optional: true as const }
          : {}),
        ...(reference ? { reference } : {}),
      }
    }

    const legacy = { ...legacyFields[logicalModelName], ...reservedFields[logicalModelName] }
    for (const name of Object.keys(legacy)) {
      if (fields[name]) {
        throw new Error(`AUTH_SCHEMA_LEGACY_FIELD_COLLISION:${physicalModelName}.${name}`)
      }
    }
    models[physicalModelName] = {
      logicalName: logicalModelName,
      physicalName: physicalModelName,
      fields,
      indexes: buildIndexes(logicalModelName, fields, table.indexes ?? []),
      ...(Object.keys(legacy).length > 0 ? { legacyFields: legacy } : {}),
    }
  }
  for (const model of Object.values(models)) {
    for (const field of Object.values(model.fields)) {
      if (!field.reference) continue
      const referencedModel = models[field.reference.model]
      const referencedField = referencedModel?.fields[field.reference.field]
      if (!referencedModel || !referencedField) {
        throw new Error(
          `AUTH_SCHEMA_REFERENCE_TARGET_UNKNOWN:${model.physicalName}.${field.physicalName}`,
        )
      }
      if (
        !referencedModel.indexes.some(
          (index) => index.fields.length === 1 && index.fields[0] === referencedField.physicalName,
        )
      ) {
        throw new Error(
          `AUTH_SCHEMA_REFERENCE_TARGET_UNINDEXED:${model.physicalName}.${field.physicalName}`,
        )
      }
    }
  }
  return { fingerprint: fingerprintAuthSchemaModels(models), models }
}

function renderMetadata(metadata: AuthSchemaMetadata): string {
  return [
    '/** This file is generated by Better Convex Nuxt. Do not edit. */',
    '// prettier-ignore',
    `const schemaMetadata = ${JSON.stringify(metadata, null, 2)} as const`,
    '',
    'export default schemaMetadata',
    '',
  ].join('\n')
}

function renderSchema(metadata: AuthSchemaMetadata): string {
  const models = Object.values(metadata.models)
  const renderedModels = models.map((model) => {
    const fields = Object.values(model.fields)
      .map((field) => {
        const base = validatorForKind(field.kind)
        const validator = field.nullable ? `v.union(v.null(), ${base})` : base
        return field.optional
          ? `    // Added after the 1.0 betas: optional so beta rows validate; always written.\n    ${/^[A-Z_$][\w$]*$/iu.test(field.physicalName) ? field.physicalName : JSON.stringify(field.physicalName)}: v.optional(${validator}),`
          : `    ${/^[A-Z_$][\w$]*$/iu.test(field.physicalName) ? field.physicalName : JSON.stringify(field.physicalName)}: ${validator},`
      })
      .join('\n')
    const legacy = Object.entries(model.legacyFields ?? {})
      .map(
        ([name, kind]) =>
          `\n    // ${reservedFields[model.logicalName]?.[name] ? 'Reserved for a later release, so it can be rolled back;' : 'Retired column: optional so earlier rows validate;'} never read or written.\n    ${/^[A-Z_$][\w$]*$/iu.test(name) ? name : JSON.stringify(name)}: v.optional(${validatorForKind(kind)}),`,
      )
      .join('')
    const indexCalls = model.indexes.map(
      (index) => `.index(${JSON.stringify(index.descriptor)}, ${JSON.stringify(index.fields)})`,
    )
    const indexes =
      indexCalls.length === 1 && `  })${indexCalls[0]},`.length <= 100
        ? indexCalls[0]
        : indexCalls.map((call) => `\n    ${call}`).join('')
    return `  ${/^[A-Z_$][\w$]*$/iu.test(model.physicalName) ? model.physicalName : JSON.stringify(model.physicalName)}: defineTable({\n${fields}${legacy}\n  })${indexes},`
  })

  return [
    '/** This file is generated by Better Convex Nuxt. Do not edit. */',
    "import { defineSchema, defineTable } from 'convex/server'",
    "import { v } from 'convex/values'",
    '',
    '// prettier-ignore',
    'export const tables = {',
    ...renderedModels,
    ...(metadata.models.rateLimit
      ? [
          '  // Singleton owned by the scheduled rate-limit sweep, outside Better Auth metadata.',
          '  bcnRateLimitCleanup: defineTable({ retentionWindow: v.number() }),',
        ]
      : []),
    '} as const',
    '',
    'const schema = defineSchema(tables)',
    '// prettier-ignore',
    `Object.defineProperty(schema, '__betterConvexNuxtAuthSchemaFingerprint', {`,
    `  value: ${JSON.stringify(metadata.fingerprint)},`,
    '})',
    '',
    'export default schema',
    '',
  ].join('\n')
}

export function generateAuthSchemaArtifacts(
  tables: BetterAuthDBSchema,
): GeneratedAuthSchemaArtifacts {
  const metadata = buildMetadata(withSessionGenerationFields(tables))
  return {
    metadata,
    metadataCode: renderMetadata(metadata),
    schemaCode: renderSchema(metadata),
  }
}

export async function createAuthSchema({
  file,
  tables,
}: {
  file?: string
  tables: BetterAuthDBSchema
}) {
  const artifacts = generateAuthSchemaArtifacts(tables)
  const target = file ?? './schema.ts'
  return {
    code: artifacts.schemaCode,
    path: target,
    overwrite: true,
  }
}
