import { dashboardInsights, INSIGHT_PERIODS } from './dashboard/insights';
import { taskWeek, weekStartOf } from './tasks/task-week';
import { redactUrl } from './log-redact';
import path from 'node:path';
import express, { NextFunction, Request, RequestHandler, Response } from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { verifyPassword, isHashed } from './password';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { CreditLimitError, DataStore, OpportunityInUseError, type DataStoreOptions } from './data/store';
import { runDueRecurring } from './finance/recurring-runner';
import { taskRecurrences } from './tasks/task-recurrence';
import { projectPriorities, projectStatuses } from './projects/project-plan';
import { registerProjectPlanRoutes } from './routes/project-plan';
import { sweepClientReminders } from './finance/client-email';
import { sweepOverdueReadings } from './inventory/cold-chain';
import { ApprovalError, type ApprovalDocType } from './approvals/approvals';
import { sweepShipments } from './logistics/shipments';
import { sendNotificationEmail, sendPasswordEmail, type PasswordEmailSender } from './email';
import { sendEmailSummaries } from './email-summary';
import { makePasswordLinkSender, registerPasswordRoutes } from './routes/password';
import { serverOcr, type Ocr } from './documents/ocr';
import { registerTaskPartRoutes } from './routes/task-parts';
import { registerTaskChecklistRoutes } from './routes/task-checklist';
import { unusablePassword } from './auth/password-tokens';
import type { GratuityLine, Notification, SanitizedUser, Task, VatTreatment, VendorBill } from './types';
import { renderHtmlPdf, renderInvoicePdf } from './pdf/invoice-pdf';
import { routeToPermission } from './authz/legacy-routes';
import { featureForRoute, moduleName, RECORD_ENTITY_MODULES } from './permissions/company-modules';
import { registerPermissionRoutes } from './permissions/routes';
import { RECORD_RULES, type RecordRuleName } from './permissions/record-rules';
import {
  NOTIFY_KEYS, catalogueKey, configuredEngine, forbiddenBody, recordShadowDivergence, ruleAllowsV2, scopeAtLeast,
  type PermissionsEngine,
} from './authz/engine';
import { effective, effectiveLegacy, type Effective } from './authz/evaluate';
import { visible, type VisibleArea, type VisibleOptions } from './authz/visible';
import { can, scopeOf } from './authz/can';
import { beyondDetail, fieldsOut, grantsOut } from './authz/describe';
import { higherThanYou, roleGuards } from './authz/guards';
import { canEditField, canViewField, fieldsWritten, mask, maskActivity, type MaskEntity, type MaskOptions, type SensitiveField } from './authz/mask';
import type { FieldOpts } from './routes/context';
import { routeDecl, type RouteDecl } from './authz/route-registry';
import { sendPortalInviteEmail, type PortalInviteSender } from './portal/portal-email';
import { createPortalRouter } from './portal/routes';
import { createPortalStaffRouter } from './portal/staff-routes';
import { createConversationStaffRouter } from './conversations/staff-routes';
import { sweepPortalDeliverableReminders } from './portal/reminders';
import { createGamesStaffRouter } from './games/staff-routes';
import { createPublicGamesRouter } from './games/public-routes';
import { createPublicKitRouter } from './workspace/public-routes';
import { createPublicJoinRouter } from './portal/join';
import { ensureFrozen } from './games/games';
import { companyCurrency } from './portal/common';
import type { PortalPdfRenderer } from './portal/client-billing-routes';
import { createSocialPublicRouter, type SocialOptions } from './social/routes';
import { FixtureMetaClient, HttpMetaClient } from './social/meta-client';
import { sweepSocial } from './social/sync';
import { instagramFigures } from './discover/figures';
import { sweepGames } from './games/collector';
import { lockedModules as academyLockedModules, missionForModule } from './academy/academy';
import { registerAcademyRoutes } from './academy/routes';
import { likersFetcherFromEnv, type LikersFetcher } from './games/likers-fetcher';
import { trackGames } from './games/tracker';
import { sweepPortalAlerts, type WhatsAppSender } from './portal/alerts';
import { sweepPortalPush } from './portal/push-alerts';
import { releaseHeldPush } from './push/quiet-hours';
import { createDiscoverStaffRouter } from './discover/staff-routes';
import { discoverScraperFromEnv, downloadImage, type DiscoverScraper } from './discover/apify';
import { discoverTick, fetchNewRoster, syncRoster } from './discover/jobs';
import { assertNoHandleClash, quickAddInfluencers } from './influencers/service';
import { cleanHandle, profileUrlOf } from './influencers/handles';
import { INFLUENCER_CSV_COLUMNS, importInfluencerRows, influencerCsvRow } from './influencers/csv';
import {
  influencerPlatforms,
  type InfluencerAccount,
  type CompanyRoleAssignment,
  type Invoice,
  type InvoiceTemplate,
  type InvoiceTemplateLayout,
  type TemplateDocType,
  type InvoiceColumn,
  type InvoiceBankAccount,
  type InvoiceSectionKey,
  invoiceSectionKeys,
  templateDocTypes,
  isLegalTemplateType,
  type InvoiceLineItem,
  type JournalEntryLine,
	  type Project,
	  type ProjectVisibility,
	  type PurchaseOrderLineItem,
	  type ProposalLineItem,
	  type SalesOrderLineItem,
  type UserRole,
  type VendorBillStatus,
  type InvoiceStatus,
  type LedgerAccountType,
  type PurchaseOrderStatus,
  type SalesOrderStatus,
  type RecordEntityType,
	  activityCategories,
	  followUpOutcomes,
	  followUpEntityTypes,
	  followUpChannels,
	  followUpPriorities,
	  leadStatuses,
	  leadSources,
	  contactPriorities,
		  opportunityStages,
		  campaignStatuses,
		  proposalStatuses,
		  vendorRequestStatuses,
		  commissionBases,
		  commissionRateTypes,
		  commissionStatuses,
		  campaignDeliverableStatuses,
		  campaignAssignmentStatuses,
		  campaignExpenseStatuses,
		  campaignFulfillments,
		  taskStatuses,
		  taskPriorities,
		} from './types';
import {
  HttpError,
  canAccessCompany,
  getAccessibleCompanyIds,
  getEffectiveRole,
  requireCompanyRole,
} from './http';
import {
  asRecord,
  enumValue,
  optionalCustomFields,
  optionalDateInput,
  optionalBoolean,
  optionalNumber,
  optionalString,
  clearableString,
  clearableNumber,
  requiredArray,
  requiredDateInput,
  requiredNumber,
  requiredString,
  stringArray,
  nameOf,
  parseNameSides,
  requireNamesLeft,
} from './validation';
import { validateInvoiceDoc } from './invoice-doc';
import { parseIdentity } from './finance/company-identity';
import type { RouteContext } from './routes/context';
import { type AuthedRequest, companyManagementRoles, handler } from './routes/shared';
import { parsePayoutAccounts } from './payout-accounts';
import { registerNotificationRoutes } from './routes/notifications';
import { registerLiveRoutes } from './routes/live';
import { createTeamChatRouter } from './teamchat/routes';
import { LiveHub, topicsFromPath } from './live/hub';
import { registerAdminRoutes } from './routes/admin';
import { registerHoldingRoutes } from './authz/holding-routes';
import { registerGroupPeopleRoutes } from './companies/people-routes';
import { registerAuthzRoutes } from './authz/routes';
import { registerStandardRoleRoutes } from './authz/standard-routes';
import { registerCustomFieldRoutes } from './routes/custom-fields';
import { registerWarehouseRoutes } from './routes/warehouses';
import { registerManufacturingRoutes } from './routes/manufacturing';
import { registerBudgetRoutes } from './routes/budgets';
import { registerQuotationRoutes } from './routes/quotations';
import { registerDeliveryRoutes } from './routes/deliveries';
import { registerWhatsappRoutes } from './routes/whatsapp';
import { registerHrRoutes } from './routes/hr';
import { registerWorkspaceRoutes } from './routes/workspace';
import { registerPushRoutes } from './routes/push';
import { registerPushActionRoutes } from './routes/push-actions';
import { pushConfigFromEnv, type PushConfig } from './push/push';
import { dispatchStaffPush, flushThreadPushes, sweepResponseOverdue } from './conversations/alerts';
import { registerRecurringRoutes } from './routes/recurring';
import { registerClientEmailRoutes } from './routes/client-email';
import { registerSearchRoutes } from './routes/search';
import { registerLibraryRoutes } from './routes/library';
import { attachmentRef, createLibraryGuard, documentRef } from './documents/library-guard';
import { autoSection } from './documents/library-store';
import { registerServiceRoutes } from './routes/services';
import { assertPaper, parsePaper, withoutType, type PaperDetails } from './documents/papers';
import { guestMayUpdate, guestTask } from './tasks/guest-assignee';
import { UMBRELLA_REFUSAL, writesLegalRecord } from './companies/umbrella';
import { DocumentTextIndex } from './documents/text-index';
import { registerApprovalRoutes } from './routes/approvals';
import { registerIntercompanyRoutes } from './routes/intercompany';
import { followLinks, registerGroupLinkRoutes } from './routes/group-links';
import { registerReadPaperRoutes, type ReadPaperOptions } from './routes/read-paper';
import { registerAssistantRoutes, type AssistantOptions } from './routes/assistant';
import { registerNameSuggestionRoutes } from './routes/name-suggestion';
import { registerShipmentRoutes } from './routes/shipments';
import { registerColdChainRoutes } from './routes/cold-chain';
import { registerQualityRoutes } from './routes/quality';
import { registerFixedAssetRoutes } from './routes/fixed-assets';
import { registerBankReconciliationRoutes } from './routes/bank-reconciliation';
import { registerCustomerReturnRoutes } from './routes/customer-returns';


// Sanitizes the influencer social accounts array from a request body.
function parseInfluencerAccounts(raw: unknown): InfluencerAccount[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object')
    .map((a) => ({
      id: typeof a.id === 'string' && a.id ? a.id : randomUUID(),
      platform: enumValue(a.platform, 'platform', influencerPlatforms),
      // Stored without "@"; the profile link is built from the handle when none was given.
      handle: cleanHandle(a.handle),
      url: optionalString(a.url) ?? profileUrlOf(String(a.platform), cleanHandle(a.handle)),
      followers: optionalNumber(a.followers),
      avgViews: optionalNumber(a.avgViews),
      engagementRate: optionalNumber(a.engagementRate),
      estimatedAvg: optionalNumber(a.estimatedAvg),
      notes: optionalString(a.notes),
    }));
}

/** Largest file (in raw bytes) accepted as a record attachment. */
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

/** One page of a document's text: `offset` and `limit` (characters) let a reader go on where it stopped. */
const textPage = (
  id: string,
  name: string,
  stored: { status: string; text: string; note?: string } | undefined,
  query: Record<string, unknown>,
) => {
  const text = stored?.text ?? '';
  const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
  const limit = Math.min(50_000, Math.max(500, Math.floor(Number(query.limit) || 12_000)));
  const page = text.slice(offset, offset + limit);
  return {
    id,
    name,
    status: stored?.status ?? 'unsupported',
    ...(stored?.note ? { note: stored.note } : {}),
    text: page,
    offset,
    totalChars: text.length,
    more: offset + page.length < text.length,
  };
};

/** A Documents → Library folder label: trimmed, at most 80 characters; blank means none. */
const libraryFolder = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new HttpError(400, 'folder must be text.');
  const folder = value.trim().replace(/\s+/g, ' ').slice(0, 80);
  return folder || null;
};
const invoiceColumnKeys: InvoiceColumn['key'][] = ['sku', 'description', 'quantity', 'unitPrice', 'amount', 'custom'];
const invoiceColumnAligns: NonNullable<InvoiceColumn['align']>[] = ['left', 'center', 'right'];

function parseInvoiceColumns(raw: unknown): InvoiceColumn[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .map((c) => ({
      id: typeof c.id === 'string' && c.id ? c.id : randomUUID(),
      key: invoiceColumnKeys.includes(c.key as any) ? (c.key as InvoiceColumn['key']) : 'custom',
      label: optionalString(c.label) ?? '',
      visible: c.visible === undefined ? true : Boolean(c.visible),
      width: optionalNumber(c.width),
      align: invoiceColumnAligns.includes(c.align as any) ? (c.align as InvoiceColumn['align']) : undefined,
    }));
}

function parseSectionBreaks(raw: unknown): InvoiceSectionKey[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  return raw.filter((k): k is InvoiceSectionKey => invoiceSectionKeys.includes(k as InvoiceSectionKey));
}

function parseBankAccounts(raw: unknown): InvoiceBankAccount[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => !!b && typeof b === 'object')
    .map((b) => ({
      id: typeof b.id === 'string' && b.id ? b.id : randomUUID(),
      bankName: optionalString(b.bankName),
      accountHolder: optionalString(b.accountHolder),
      accountNumber: optionalString(b.accountNumber),
      iban: optionalString(b.iban),
      swift: optionalString(b.swift),
      currency: optionalString(b.currency),
    }));
}

/** A request whose declared permission was decided by can() under v2 (see guardUndecided). */
type DecidedRequest = AuthedRequest & { authzDecided?: boolean };

export interface CreateServerOptions extends DataStoreOptions {
  /** Read stored files' text at start-up for search (default: on, except under NODE_ENV=test). */
  documentTextBackfill?: boolean;
  /** The in-app assistant's model; tests pass a scripted one. */
  assistant?: AssistantOptions;
  readPaper?: ReadPaperOptions;
  allowSeedReset?: boolean;
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
  /**
   * An already-open store to serve from, instead of opening a second
   * connection to the same file. Callers that need direct store access
   * alongside the server should pass theirs — two better-sqlite3 connections
   * on one database contend over locks and complicate write visibility.
   */
  store?: DataStore;
  /** Overrides the permissions engine, bypassing PERMISSIONS_ENGINE. For tests. */
  permissionsEngine?: PermissionsEngine;
  /** Overrides the route registry lookup (authz/route-registry.ts routeDecl). For tests. */
  routeLookup?: (method: string, path: string) => RouteDecl | undefined;
  /** The company the public portals serve. Unset leaves the portal API off. */
  portalCompanyId?: string;
  /** Sends password links (invitation, reset). Overridden in tests. */
  sendPasswordEmail?: PasswordEmailSender;
  /** Reads images and scanned PDFs. Default: the server's own (off under tests); null turns it off. */
  ocr?: Ocr | null;
  /** Sends portal invitation emails. Overridden in tests. */
  sendPortalInvite?: PortalInviteSender;
  /** Document renderer for the client portal's invoices, receipts and statements. Tests pass a fake. */
  portalPdf?: PortalPdfRenderer;
  /** Instagram connections. Tests pass a fixture client; production builds one from META_* env. */
  social?: SocialOptions;
  /** WhatsApp alerts to portal users; defaults to the company's Green API number. */
  portalWhatsApp?: WhatsAppSender;
  /** Who liked a post (a self-hosted worker or an Apify actor); defaults to the environment. */
  likersFetcher?: LikersFetcher;
  /** Where the influencer directory's figures come from; defaults to the environment (Apify, or fixtures). */
  discoverScraper?: DiscoverScraper | null;
  /**
   * Whether unfinished Academy missions lock modules in real companies. On by
   * default; off under NODE_ENV=test unless a test turns it on; ACADEMY_ENFORCE=false
   * switches it off in an emergency.
   */
  academyEnforce?: boolean;
  /** Phone notifications (Web Push). Defaults to PUSH_VAPID_* env; tests pass a fake sender. */
  push?: PushConfig;
  /** Observes every record-rule decision. For tests. */
  onRuleDecision?: (decision: { rule: RecordRuleName; companyId: string; userId: string; allowed: boolean }) => void;
}

const invoiceStatuses: InvoiceStatus[] = ['Draft', 'Sent', 'Paid', 'Overdue'];
const invoiceTemplateLayouts: InvoiceTemplateLayout[] = ['classic', 'modern', 'compact', 'letterhead'];
const vendorBillStatuses: VendorBillStatus[] = ['Draft', 'Approved', 'Paid', 'Overdue'];
const purchaseOrderStatuses: PurchaseOrderStatus[] = [
  'Draft',
  'Ordered',
  'Partially Received',
  'Received',
  'Cancelled',
];
const salesOrderStatuses: SalesOrderStatus[] = ['Draft', 'Confirmed', 'Invoiced', 'Cancelled'];

import { sendWhatsappMedia, sendWhatsappText } from './services/whatsappSender';
import { agreementPdf, invoicePdf, PdfUnavailableError, vendorBillPdf } from './pdf/document-pdf';
import { runCampaignPass } from './services/whatsappCampaigns';
import { normalizeNiches } from './niches';
import { subtreeIds, topOf } from './companies/tree';
import { planGroupScope, SCOPE_ROLES, scopeGiven, type WorkScope } from './companies/work-scope';
import { askedCompanyIds, groupDashboard, groupMyWork, groupInsights } from './authz/group-dashboard';
import { agreementView, setAgreementStatus, syncCampaignAgreements } from './crm/agreements';
const ledgerAccountTypes: LedgerAccountType[] = [
  'Asset',
  'Liability',
  'Equity',
  'Revenue',
  'Expense',
];
const userRoles: UserRole[] = ['Admin', 'Manager', 'Employee', 'Accountant'];
const clientStatuses = ['Lead', 'Active', 'At Risk', 'Inactive'] as const;
const contactRoles = ['Lead', 'Client', 'Vendor', 'Influencer', 'Partner'] as const;
const activityEntityTypes = [
  'contact',
  'opportunity',
  'vendor_request',
  'commission',
  'client',
  'project',
  'task',
  'supplier',
  'inventory_item',
  'purchase_order',
  'sales_order',
  'invoice',
  'vendor_bill',
] as const;
/**
 * A caller-chosen user id (imports keep ids stable). Ids reach queries and
 * URLs, so only letters, digits, dash, underscore and dot are accepted.
 */
const userIdFromBody = (value: unknown): string | undefined => {
  const id = optionalString(value);
  if (id === undefined || id === '') return undefined;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) {
    throw new HttpError(400, 'id may contain only letters, digits, dot, dash and underscore (at most 64).');
  }
  return id;
};

const recordEntityTypes = [
  ...activityEntityTypes,
  'expense',
  'company',
  'ledger_account',
  'journal_entry',
  'payment',
  'vendor_payment',
  'purchase_receipt',
  'stock_movement',
] as const;

const parseAllowedOrigins = () =>
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const defaultAllowedOrigins = new Set([
  'http://localhost:9002',
  'http://127.0.0.1:9002',
  'http://localhost:9003',
  'http://127.0.0.1:9003',
]);

const isLoopbackDevOrigin = (origin: string) => {
  if (process.env.NODE_ENV === 'production') return false;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      && /^https?:$/.test(parsed.protocol)
    );
  } catch {
    return false;
  }
};

const isAllowedOrigin = (origin?: string) => {
  if (!origin) return true;

  const configuredOrigins = parseAllowedOrigins();
  if (configuredOrigins.includes('*')) {
    return true;
  }
  if (configuredOrigins.includes(origin) || defaultAllowedOrigins.has(origin)) {
    return true;
  }
  if (isLoopbackDevOrigin(origin)) {
    return true;
  }

  try {
    const parsed = new URL(origin);
    if (
      parsed.protocol === 'https:'
      && parsed.hostname.endsWith('.devtunnels.ms')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
};

const csvEscape = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  if (raw.includes(',') || raw.includes('"') || raw.includes('\n')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
};

const toCsv = (headers: string[], rows: Array<Array<unknown>>): string => {
  const headerRow = headers.map(csvEscape).join(',');
  const body = rows.map((row) => row.map(csvEscape).join(',')).join('\n');
  return body ? `${headerRow}\n${body}` : `${headerRow}\n`;
};

/**
 * A refusal from the data layer: a plain Error thrown inside data/store. Its
 * message is written for the user. Integration and configuration failures
 * (also plain Errors, but thrown elsewhere) stay 500 and are logged.
 */
const isDataRuleError = (error: unknown): error is Error => {
  if (!(error instanceof Error) || Object.getPrototypeOf(error) !== Error.prototype || !error.message) return false;
  const firstFrame = (error.stack || '').split('\n').find((line) => line.trim().startsWith('at '));
  return Boolean(firstFrame && /[\\/]data[\\/]store\.(js|ts)/.test(firstFrame));
};


const parseCompanyRoles = (value: unknown, fieldName = 'companyRoles'): CompanyRoleAssignment[] => {
  const rows = requiredArray<unknown>(value, fieldName);
  if (rows.length === 0) {
    throw new HttpError(400, `${fieldName} must contain at least one assignment.`);
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `${fieldName}[${index}]`);
    return {
      companyId: requiredString(record.companyId, `${fieldName}[${index}].companyId`),
      role: enumValue(record.role, `${fieldName}[${index}].role`, userRoles),
      positionId: optionalString(record.positionId),
    };
  });
};

const parseInvoiceLineItems = (value: unknown): InvoiceLineItem[] => {
  const rows = requiredArray<unknown>(value, 'lineItems');
  if (rows.length === 0) {
    throw new HttpError(400, 'lineItems must contain at least one item.');
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `lineItems[${index}]`);
    const quantity = requiredNumber(record.quantity ?? 1, `lineItems[${index}].quantity`);
    const unitPrice = requiredNumber(record.unitPrice ?? record.amount ?? 0, `lineItems[${index}].unitPrice`);
    return {
      taskId: optionalString(record.taskId),
      itemType: enumValue(
        record.itemType ?? (record.taskId ? 'Task' : 'Manual'),
        `lineItems[${index}].itemType`,
        ['Task', 'Manual'],
      ),
      sku: optionalString(record.sku),
      description: requiredString(record.description, `lineItems[${index}].description`, {
        min: 2,
      }),
      descriptionAr: optionalString(record.descriptionAr),
      descriptionEn: optionalString(record.descriptionEn),
      quantity,
      unitPrice,
      discount: record.discount != null ? optionalNumber(record.discount) : undefined,
      discountType: record.discountType === 'amount' ? 'amount' : record.discountType === 'percent' ? 'percent' : undefined,
      amount: requiredNumber(
        record.amount ?? quantity * unitPrice,
        `lineItems[${index}].amount`,
      ),
      custom: parseLineCustom(record.custom, index),
      vatTreatment: record.vatTreatment == null || record.vatTreatment === ''
        ? undefined
        : enumValue(record.vatTreatment, `lineItems[${index}].vatTreatment`, ['standard', 'zero', 'exempt', 'out_of_scope'] as VatTreatment[]),
    };
  });
};

/** Values for a template's custom columns: short text, keyed by column id. */
const parseLineCustom = (value: unknown, index: number): Record<string, string> | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, `lineItems[${index}].custom must be an object.`);
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key]) => /^[\w.-]{1,64}$/.test(key))
    .map(([key, raw]) => [key, String(raw ?? '').slice(0, 2000)] as const);
  return entries.length ? Object.fromEntries(entries) : undefined;
};

const parsePurchaseOrderItems = (value: unknown): PurchaseOrderLineItem[] => {
  const rows = requiredArray<unknown>(value, 'items');
  if (rows.length === 0) {
    throw new HttpError(400, 'items must contain at least one line item.');
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `items[${index}]`);
    const quantity = requiredNumber(record.quantity, `items[${index}].quantity`);
    const unitCost = requiredNumber(record.unitCost, `items[${index}].unitCost`);
    return {
      inventoryItemId: optionalString(record.inventoryItemId),
      sku: optionalString(record.sku),
      description: requiredString(record.description, `items[${index}].description`, { min: 2 }),
      quantity,
      unitCost,
      lineTotal: requiredNumber(
        record.lineTotal ?? quantity * unitCost,
        `items[${index}].lineTotal`,
      ),
    };
  });
};

const parseSalesOrderItems = (value: unknown): SalesOrderLineItem[] => {
  const rows = requiredArray<unknown>(value, 'items');
  if (rows.length === 0) {
    throw new HttpError(400, 'items must contain at least one line item.');
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `items[${index}]`);
    const quantity = requiredNumber(record.quantity, `items[${index}].quantity`);
    const unitPrice = requiredNumber(record.unitPrice, `items[${index}].unitPrice`);
    return {
      inventoryItemId: optionalString(record.inventoryItemId),
      sku: optionalString(record.sku),
      description: requiredString(record.description, `items[${index}].description`, { min: 2 }),
      descriptionAr: optionalString(record.descriptionAr),
      descriptionEn: optionalString(record.descriptionEn),
      quantity,
      unitPrice,
      discount: record.discount != null ? optionalNumber(record.discount) : undefined,
      discountType: record.discountType === 'amount' ? 'amount' : record.discountType === 'percent' ? 'percent' : undefined,
      lineTotal: requiredNumber(
        record.lineTotal ?? quantity * unitPrice,
        `items[${index}].lineTotal`,
      ),
    };
  });
};

const parseProposalItems = (value: unknown): ProposalLineItem[] => {
  const rows = requiredArray<unknown>(value, 'items');
  if (rows.length === 0) {
    throw new HttpError(400, 'items must contain at least one proposal line item.');
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `items[${index}]`);
    const quantity = requiredNumber(record.quantity ?? 1, `items[${index}].quantity`);
    const unitPrice = requiredNumber(record.unitPrice, `items[${index}].unitPrice`);
    return {
      description: requiredString(record.description, `items[${index}].description`, { min: 2 }),
      quantity,
      unitPrice,
      lineTotal: requiredNumber(record.lineTotal ?? quantity * unitPrice, `items[${index}].lineTotal`),
    };
  });
};

const parsePurchaseReceiptItems = (
  value: unknown,
): Array<{
  lineIndex: number;
  quantity: number;
  lotNumber?: string;
  expiryDate?: string;
  manufactureDate?: string;
}> => {
  const rows = requiredArray<unknown>(value, 'items');
  if (rows.length === 0) {
    throw new HttpError(400, 'items must contain at least one receipt line.');
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `items[${index}]`);
    const lineIndex = requiredNumber(record.lineIndex, `items[${index}].lineIndex`);
    const quantity = requiredNumber(record.quantity, `items[${index}].quantity`);
    if (!Number.isInteger(lineIndex) || lineIndex < 0) {
      throw new HttpError(400, `items[${index}].lineIndex must be a non-negative integer.`);
    }
    if (quantity <= 0) {
      throw new HttpError(400, `items[${index}].quantity must be greater than zero.`);
    }
    return {
      lineIndex,
      quantity,
      lotNumber: optionalString(record.lotNumber),
      expiryDate: optionalDateInput(record.expiryDate),
      manufactureDate: optionalDateInput(record.manufactureDate),
    };
  });
};

const parsePurchaseRequisitionItems = (value: unknown) => {
  const rows = requiredArray<unknown>(value, 'items');
  if (rows.length === 0) {
    throw new HttpError(400, 'items must contain at least one requisition line.');
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `items[${index}]`);
    const quantity = requiredNumber(record.quantity, `items[${index}].quantity`);
    if (quantity <= 0) {
      throw new HttpError(400, `items[${index}].quantity must be greater than zero.`);
    }
    return {
      inventoryItemId: optionalString(record.inventoryItemId),
      sku: optionalString(record.sku),
      description: requiredString(record.description, `items[${index}].description`, { min: 1 }),
      quantity,
      estimatedUnitCost: record.estimatedUnitCost !== undefined
        ? requiredNumber(record.estimatedUnitCost, `items[${index}].estimatedUnitCost`)
        : 0,
    };
  });
};

const parseJournalLines = (value: unknown): JournalEntryLine[] => {
  const rows = requiredArray<unknown>(value, 'lines');
  if (rows.length === 0) {
    throw new HttpError(400, 'lines must contain at least one row.');
  }
  return rows.map((row, index) => {
    const record = asRecord(row, `lines[${index}]`);
    return {
      id: optionalString(record.id) || '',
      accountId: requiredString(record.accountId, `lines[${index}].accountId`),
      description: optionalString(record.description),
      debit: requiredNumber(record.debit ?? 0, `lines[${index}].debit`),
      credit: requiredNumber(record.credit ?? 0, `lines[${index}].credit`),
    };
  });
};

const defaultPassword = () => Math.random().toString(36).slice(-8);

// Throttle credential stuffing / brute force on login. Relaxed under tests.
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  // Only enforce in production so tests and local dev aren't throttled.
  skip: () => process.env.NODE_ENV !== 'production',
  message: { message: 'Too many login attempts. Please try again in a few minutes.' },
});

/**
 * Which upstream proxies may speak for the client's address.
 *
 * Behind nginx every request reaches the API from 127.0.0.1. Without this,
 * the login rate limiter keyed every visitor to that one address, so the
 * whole company shared ten login attempts per fifteen minutes and anyone
 * could lock everyone out. Loopback is the default because nginx runs on the
 * same host; a request arriving directly from the internet is not loopback,
 * so its X-Forwarded-For is still ignored.
 *
 * TRUST_PROXY overrides it with "false", a hop count, or a subnet list.
 */
export function trustProxySetting(raw = process.env.TRUST_PROXY): boolean | number | string {
  const value = raw?.trim();
  if (!value) return 'loopback';
  if (value === 'false') return false;
  if (value === 'true') {
    throw new Error(
      'TRUST_PROXY=true trusts an address any client can supply. Use a hop count or a subnet such as "loopback".',
    );
  }
  return /^\d+$/.test(value) ? Number(value) : value;
}

/**
 * Instagram connections from the environment: the real Meta app when its
 * credentials are set, recorded fixtures when SOCIAL_FIXTURES=1 (local only),
 * otherwise off.
 */
function socialFromEnv(): SocialOptions | undefined {
  const base = (process.env.PUBLIC_BASE_URL || 'http://localhost:4005').replace(/\/$/, '');
  const portalReturnUrl = `${(process.env.PORTAL_INFLUENCER_URL || 'http://localhost:9004').replace(/\/$/, '')}/connections`;
  const redirectUri = `${base}/social/instagram/callback`;
  if (process.env.META_APP_ID && process.env.META_APP_SECRET) {
    return {
      client: new HttpMetaClient({ appId: process.env.META_APP_ID, appSecret: process.env.META_APP_SECRET }),
      appSecret: process.env.META_APP_SECRET, redirectUri, portalReturnUrl,
      webhookVerifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN || undefined,
    };
  }
  if (process.env.SOCIAL_FIXTURES === '1' && process.env.NODE_ENV !== 'production') {
    return { client: new FixtureMetaClient(path.join(__dirname, '..', 'test', 'fixtures', 'meta')), appSecret: 'fixtures', redirectUri, portalReturnUrl };
  }
  return undefined;
}

export function createServer(options: CreateServerOptions = {}) {
  const logger = options.logger ?? console;
  const push = options.push ?? pushConfigFromEnv();
  const allowSeedReset =
    options.allowSeedReset ?? process.env.ALLOW_SEED_RESET === 'true';
  const store = options.store ?? new DataStore({
    dbPath: options.dbPath,
    seedOnEmpty: options.seedOnEmpty ?? process.env.SEED_ON_EMPTY !== 'false',
  });

  // Critical notifications email immediately; normal ones wait for the digest.
  const dispatchCriticalEmails = async (notifications: Notification[]) => {
    for (const n of notifications) {
      if (n.priority !== 'critical') continue;
      try {
        if (!store.getNotificationPrefs(n.userId)[n.category].email) continue;
        const user = store.getUserById(n.userId);
        if (!user?.email) continue;
        const result = await sendNotificationEmail({
          to: user.email,
          name: user.name,
          title: n.title,
          body: n.body,
          link: n.link,
        });
        if (result.sent) store.markNotificationEmailed([n.id]);
      } catch (error) {
        logger.error('[notifications] critical email failed', error);
      }
    }
  };
  // Fire-and-forget so notification creation never blocks on email I/O.
  // Every notification also goes to the person's phones when that category's push is on
  // (conversations/alerts.ts: message alerts throttled per thread, preview only if allowed).
  const dispatchPush = async (notifications: Notification[]) => {
    if (!push) return;
    await dispatchStaffPush(store, push.send, notifications, Date.now(), (error) => logger.warn('[push] could not send a staff notification', error));
  };

  const liveHub = new LiveHub();

  store.setOnNotificationsCreated((notifications) => {
    void dispatchCriticalEmails(notifications);
    void dispatchPush(notifications);
    // Open screens of the people notified fetch again: the bell, and the inbox for messages.
    const byUser = new Map<string, Set<string>>();
    for (const n of notifications) {
      const topics = byUser.get(n.userId) ?? new Set(['notifications']);
      if (n.category === 'messages') topics.add('inbox');
      byUser.set(n.userId, topics);
    }
    for (const [userId, topics] of byUser) liveHub.publish({ userIds: [userId], topics: [...topics] });
  });

  // Background sweep: every 30 minutes, queue InvoiceOverdue follow-ups for
  // any unpaid invoice past its dueDate. Idempotent — won't duplicate.
  // Disabled in test environment to avoid leaking timers.
  if (process.env.NODE_ENV !== 'test') {
    const sweepIntervalMs =
      Number(process.env.FOLLOWUP_SWEEP_INTERVAL_MS) || 30 * 60 * 1000;
    const runSweep = () => {
      try {
        const created = store.sweepOverdueInvoiceFollowups();
        if (created > 0) {
          logger.info(`[followups] created ${created} overdue-invoice follow-up(s)`);
        }
      } catch (error) {
        logger.error('[followups] overdue sweep failed', error);
      }
    };
    setTimeout(runSweep, 30 * 1000).unref?.();
    setInterval(runSweep, sweepIntervalMs).unref?.();

    // Every 5 minutes: warn whoever answers a thread that has passed its response target.
    setInterval(() => {
      const now = new Date().toISOString();
      for (const companyId of store.conversations.companiesWaiting()) {
        try {
          sweepResponseOverdue(store, companyId, now);
        } catch (error) {
          logger.error('[conversations] response-overdue sweep failed', error);
        }
      }
    }, 5 * 60 * 1000).unref?.();

    // Every minute: message alerts held back by the push window go out with their current count.
    if (push) {
      setInterval(() => {
        void flushThreadPushes(store, push.send, Date.now(), (error) => logger.warn('[push] could not send a staff notification', error))
          .catch((error) => logger.error('[conversations] push flush failed', error));
      }, 60 * 1000).unref?.();
    }

    // Every minute: once quiet hours end, each person with held pushes gets one summary.
    if (push) {
      setInterval(() => {
        const now = new Date().toISOString();
        for (const company of store.listCompanies()) {
          releaseHeldPush(store, push.send, company.id, now)
            .catch((error) => logger.error('[push] morning summary failed', error));
        }
      }, 60 * 1000).unref?.();
    }

    // Hourly: generate due/overdue task + follow-up reminder notifications
    // (deduped to once per day per item by the store).
    const runReminders = () => {
      try {
        store.sweepSnoozedFollowups(); // wake snoozed follow-ups before reminding
        const tasks = store.sweepTaskDueReminders() + store.sweepTaskStartAlerts() + store.sweepWeeklyTaskReports();
        store.sweepProjectBudgetAlerts();
        const followups = store.sweepFollowupDueReminders();
        const overdue = store.sweepOverdueInvoiceNotifications();
        const lowStock = store.sweepLowStockNotifications();
        const expiring = store.sweepExpiryNotifications();
        store.sweepPaperExpiry();
        store.sweepContracts();
        store.employeeFiles.sweepExpiry();
        sweepOverdueReadings(store);
        sweepShipments(store);
        void sweepClientReminders(store)
          .then((n) => { if (n > 0) logger.info(`[reminders] ${n} overdue reminder(s) emailed to clients`); })
          .catch((error) => logger.error('[reminders] client reminder sweep failed', error));
        const recurring = runDueRecurring(store);
        if (recurring.created + recurring.held + recurring.failed > 0) {
          logger.info(`[recurring] ${recurring.created} created, ${recurring.held} held as draft, ${recurring.failed} failed`);
        }
        const portalCompany = options.portalCompanyId ?? process.env.PORTAL_COMPANY_ID;
        const portalDue = portalCompany && store.getCompanyById(portalCompany) ? sweepPortalDeliverableReminders(store, portalCompany) : 0;
        if (portalDue > 0) logger.info(`[portal] ${portalDue} deliverable due-soon reminder(s)`);
        if (portalCompany && social) {
          void sweepSocial(store, social.client, portalCompany, new Date(), (url) => downloadImage(url))
            .then(() => collectGamesNow())
            .catch((error) => logger.error('[social] sweep failed', error));
        }
        // Freeze games that ended since the last sweep, even if nobody looked at them.
        if (portalCompany && store.getCompanyById(portalCompany)) {
          store.games.list(portalCompany)
            .filter((g) => g.publishedAt && !g.frozenAt && !g.archivedAt && Date.parse(g.endsAt) <= Date.now())
            .forEach((g) => ensureFrozen(store, g));
        }
        const approvals = store.sendApprovalReminders();
        if (approvals.reminded + approvals.escalated > 0) logger.info(`[notifications] approvals: ${approvals.reminded} reminded, ${approvals.escalated} escalated`);
        if (tasks + followups + overdue + lowStock + expiring > 0) {
          logger.info(`[notifications] reminders: ${tasks} task, ${followups} follow-up, ${overdue} overdue invoice, ${lowStock} low stock, ${expiring} expiry`);
        }
      } catch (error) {
        logger.error('[notifications] reminder sweep failed', error);
      }
    };
    setTimeout(runReminders, 60 * 1000).unref?.();
    setInterval(runReminders, 60 * 60 * 1000).unref?.();

    // Hourly: the email summary of each person whose summary is due (weekly on Sunday 08:00 Muscat by default).
    // One run at a time: a slow send must not let the next hour send the same summary again.
    let summariesRunning = false;
    const runSummaries = () => {
      if (summariesRunning) return;
      summariesRunning = true;
      void sendEmailSummaries(store, new Date(), undefined, (error) => logger.error('[notifications] summary email failed', error))
        .then((n) => { if (n > 0) logger.info(`[notifications] ${n} summary email(s) sent`); })
        .catch((error) => logger.error('[notifications] summary run failed', error))
        .finally(() => { summariesRunning = false; });
    };
    setTimeout(runSummaries, 2 * 60 * 1000).unref?.();
    setInterval(runSummaries, 60 * 60 * 1000).unref?.();
  }

  const app = express();

  app.set('trust proxy', trustProxySetting());
  app.use(
    cors({
      origin(origin, callback) {
        callback(null, isAllowedOrigin(origin));
      },
      credentials: true,
    }),
  );
  // Template assets are sent as base64 data URLs. The UI accepts letterhead
  // files up to 8 MiB, which expand to roughly 10.7 MiB inside JSON. Keep the
  // larger parser scoped to document templates so unrelated endpoints retain
  // the stricter global upload limit.
  const templateAssetJson = express.json({ limit: '12mb' });
  app.use((req, res, next) => (
    /^\/(?:companies\/[^/]+\/)?(?:invoice-templates|work-templates|document-identity|document-templates|documents)(?:\/|$)/
      .test(req.path)
      ? templateAssetJson(req, res, next)
      : next()
  ));
  // Record attachments carry base64-encoded file bytes, which inflate ~33%. Allow
  // a generous parser only on the attachment upload path so real files (receipts,
  // scans, small PDFs) go through while other endpoints keep the stricter limit.
  const attachmentJson = express.json({ limit: '28mb' });
  app.use((req, res, next) => (
    ((/^\/companies\/[^/]+\/records\/[^/]+\/[^/]+\/attachments$/.test(req.path) || /^\/companies\/[^/]+\/whatsapp\/send-media$/.test(req.path) || /^\/companies\/[^/]+\/library\/files$/.test(req.path) || req.path === '/assistant/files') && req.method === 'POST')
      ? attachmentJson(req, res, next)
      : next()
  ));
  // Portal files are capped at 10 MB of real content (portal/files.ts); base64
  // inside JSON inflates that by a third, so these upload paths get room for it.
  const portalFileJson = express.json({ limit: '16mb' });
  app.use((req, res, next) => (
    req.method === 'POST' && (/^\/portal-api\/(?:client|influencer)\/files$/.test(req.path)
      || /^\/companies\/[^/]+\/contacts\/[^/]+\/files$/.test(req.path)
      || /^\/portal-api\/influencer\/workspace\/deals\/[^/]+\/files$/.test(req.path)
      // A supplier bill or receipt to read (10 MB at most).
      || /^\/companies\/[^/]+\/(?:finance\/vendor-bills|expenses)\/read-paper$/.test(req.path)
      // A fingerprint device's month report (.xls).
      || /^\/companies\/[^/]+\/attendance\/import$/.test(req.path)
      // A person's file on their employee record (10 MB at most).
      || /^\/employees\/[^/]+\/files$/.test(req.path) || req.path === '/me/employee-files')
      ? portalFileJson(req, res, next)
      : next()
  ));
  app.use(express.json({
    limit: '4mb',
    // Meta signs the exact bytes it sent; keep them for the webhook's signature check.
    verify: (req, _res, buf) => {
      if (req.url?.startsWith('/social/meta/webhook') || req.url?.startsWith('/whatsapp/cloud-webhook/')) (req as typeof req & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
    },
  }));

  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      logger.info(`${req.method} ${redactUrl(req.originalUrl)} ${res.statusCode} ${Date.now() - startedAt}ms`);
    });
    next();
  });

  // Every successful change tells colleagues' open screens which topics moved
  // (live/hub.ts). Per-person paths are left out: nobody else shows them.
  // The company comes from the path, else the request, else the saved record
  // the route answers with, else (for a delete) the record looked up first. When
  // none says, and the person works in several companies, nothing is sent:
  // a signal must never reach a company the change was not in.
  const PERSONAL_PATHS = /^\/(?:auth|notifications|push|live|admin|me)(?:\/|$)/;
  const companyOfRecord = (path: string): string | undefined => {
    const m = /^\/(tasks|projects)\/([^/]+)/.exec(path);
    if (!m) return undefined;
    return m[1] === 'tasks' ? store.getTaskById(m[2])?.companyId : store.getProjectById(m[2])?.companyId;
  };
  const companyIn = (value: unknown): string | undefined => {
    const id = value && typeof value === 'object' ? (value as { companyId?: unknown }).companyId : undefined;
    return typeof id === 'string' && id ? id : undefined;
  };
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const path = req.originalUrl.split('?')[0];
    // Staff chats signal their members themselves (routes/team-chat.ts), never the whole company.
    if (PERSONAL_PATHS.test(path) || /\/team-chats(?:\/|$)/.test(path)) return next();
    const { companyId: pathCompany, topics } = topicsFromPath(path);
    if (topics.length === 0) return next();
    const before = pathCompany ? undefined : companyOfRecord(path);
    let answered: unknown;
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      answered = body;
      return json(body);
    };
    res.on('finish', () => {
      const user = (req as AuthedRequest).user;
      if (!user || res.statusCode >= 400) return;
      // Under v2 a person reached through a group publishes for that company too.
      const accessible = accessibleCompanyIds(user);
      const companyId = pathCompany ?? companyIn(req.body) ?? companyIn(answered) ?? before
        ?? (accessible.length === 1 ? accessible[0] : undefined);
      if (companyId && accessible.includes(companyId)) liveHub.publish({ companyId, topics });
    });
    next();
  });

  /**
   * A module the company switched off (permissions/company-modules.ts) is off
   * for everyone in it, admins included, whatever their groups grant.
   */
  const moduleOff = (module: string) =>
    new HttpError(403, `${moduleName(module)} is turned off for this company.`, { code: 'MODULE_OFF', module });
  const requireModuleOn = (companyId: string, module: string) => {
    if (!store.isModuleEnabled(companyId, module)) throw moduleOff(module);
  };
  /** A feature with no permissions of its own (the inbox, follow-ups...) is found from the route's path. */
  const requireFeatureOn = (req: AuthedRequest, companyId: string) => {
    const feature = featureForRoute(req.route?.path ?? req.path);
    if (feature) requireModuleOn(companyId, feature);
  };

  const engine: PermissionsEngine = options.permissionsEngine ?? configuredEngine();
  const lookupRoute = options.routeLookup ?? routeDecl;
  /** The matched route's full Express path (sub-routers are mounted at fixed paths or none). */
  const routePathOf = (req: Request): string | undefined =>
    req.route ? `${req.baseUrl ?? ''}${req.route.path as string}` : undefined;
  /** The matched route's declaration in authz/route-registry.ts, if any. */
  const declOf = (req: Request): RouteDecl | undefined => {
    const fullPath = routePathOf(req);
    // Express answers HEAD with the GET handler; it is decided as that GET.
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    return fullPath ? lookupRoute(method, fullPath) : undefined;
  };
  /** Configuration errors (undeclared routes, gates without a key) are logged once per route per process. */
  const loggedOnce = new Set<string>();
  const errorOnce = (id: string, message: string) => {
    if (loggedOnce.has(id)) return;
    loggedOnce.add(id);
    logger.error(message);
  };
  if (process.env.AUTHZ_ENGINE) {
    logger.warn('AUTHZ_ENGINE is ignored; PERMISSIONS_ENGINE (legacy | shadow | v2) decides.');
  }
  if (engine !== 'legacy') {
    logger.info(`PERMISSIONS_ENGINE=${engine}: ${engine === 'shadow'
      ? 'roles decide; disagreements with v2 are written to authz_divergence'
      : 'declared permissions decide'}.`);
  }

  store.setPermissionHolders({
    engine,
    holds: (userId, companyId, permission) => {
      const need = NOTIFY_KEYS[permission];
      if (!need) {
        logger.error(`[authz] notification permission ${permission} has no v2 key (authz/engine.ts NOTIFY_KEYS); nobody is notified under v2.`);
        return false;
      }
      return scopeAtLeast(scopeOf(effective(store, userId), need.key, companyId), need.min);
    },
    diverged: (userId, companyId, permission, legacyAllowed, newAllowed) => recordShadowDivergence(store, {
      userId, companyId, key: NOTIFY_KEYS[permission]?.key ?? permission, route: `notify ${permission}`, legacyAllowed, newAllowed,
    }),
  });

  // Shadow disagreements are kept 14 days (the shadow week and a little after).
  if (process.env.NODE_ENV !== 'test') {
    const prune = () => {
      try {
        const removed = store.pruneAuthzDivergences(14);
        if (removed > 0) logger.info(`[authz] pruned ${removed} shadow disagreement(s) older than 14 days`);
      } catch (error) {
        logger.warn(`[authz] pruning shadow disagreements failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    prune();
    setInterval(prune, 24 * 60 * 60 * 1000).unref?.();
  }

  /**
   * The person's effective permissions, read once per request: a list that
   * checks every row (canViewTask) must not re-read authz_version per row.
   */
  const effectiveFor = (req: AuthedRequest): Effective => {
    const r = req as AuthedRequest & { authzEffective?: Effective };
    r.authzEffective ??= effective(store, req.user!.id);
    return r.authzEffective;
  };

  /**
   * The Effective that decides what this person SEES (authz/visible.ts), read
   * once per request. Ruling D: legacy and shadow use the role's template
   * (effectiveLegacy), so lists answer exactly as the roles did; v2 the real one.
   */
  const viewerOf = (req: AuthedRequest): Effective => {
    if (engine === 'v2') return effectiveFor(req);
    const r = req as AuthedRequest & { authzLegacyEffective?: Effective };
    if (!r.authzLegacyEffective) {
      const legacy = effectiveLegacy(store, req.user!.id);
      // I-5: under shadow every read filter compares its scope with v2's and
      // logs a difference (kind 'scope'); a scope comparison, deduped hourly.
      r.authzLegacyEffective = engine === 'shadow'
        ? {
          ...legacy,
          onScope: (key, companyId, legacyScope) => {
            try {
              const newScope = scopeOf(effectiveFor(req), key, companyId);
              if (newScope === legacyScope) return;
              recordShadowDivergence(store, {
                userId: req.user!.id, companyId, key, route: `scope ${req.method} ${routePathOf(req) ?? req.path}`,
                legacyAllowed: legacyScope !== null, newAllowed: newScope !== null, kind: 'scope', legacyScope, newScope,
              });
            } catch (error) {
              logger.warn(`[authz] shadow scope comparison failed: ${error instanceof Error ? error.message : String(error)}`);
            }
          },
        }
        : legacy;
    }
    return r.authzLegacyEffective;
  };

  /** No higher than me and the lock-out guard, as the People API applies them (authz/guards.ts). */
  const userGuards = roleGuards(store, engine);
  /**
   * C-1: changing or removing someone's role in a company. v2: the actor must
   * hold everything the person holds there now (the new role is checked by
   * assertRolesWithin). Every engine: the change is lock-out guarded.
   */
  const requireTargetWithin = (req: AuthedRequest, targetId: string, companyIds: readonly string[]) => {
    if (engine !== 'v2' || req.user!.isSuperAdmin) return;
    const target = userGuards.effectiveOf(targetId);
    for (const companyId of companyIds) {
      const current = target.byCompany.get(companyId);
      const excess = beyondDetail(viewerOf(req).byCompany.get(companyId), grantsOut(current), fieldsOut(current));
      if (excess.length) {
        throw new HttpError(403, 'They have access you don\'t, so you can\'t change their roles. Ask an Admin.', {
          code: 'HIGHER_THAN_YOU', target: true, permission: excess[0].key, missing: excess.map((e) => e.key), excess,
        });
      }
    }
  };

  /** One record of a scoped area, by the same rule as its list. */
  const canSee = (req: AuthedRequest, area: VisibleArea, companyId: string, id: string, options: VisibleOptions = {}): boolean =>
    store.isVisibleTo(viewerOf(req), area, companyId, id, options);

  /** A record the person may not see is a 404: never reveal that it exists. */
  const requireVisible = (req: AuthedRequest, area: VisibleArea, companyId: string, id: string, what = 'Not found.') => {
    if (!canSee(req, area, companyId, id)) throw new HttpError(404, what);
  };

  /** Under v2, asking the route's own declared key counts as deciding the request. */
  const markDecided = (req: AuthedRequest, key: string | undefined) => {
    if (engine === 'v2' && key && key === catalogueKey(declOf(req)?.permission)) (req as DecidedRequest).authzDecided = true;
  };

  /**
   * v2 decides every route declared with a catalogue key: `can(declaredKey)` in
   * the request's company. Called from the auth middleware (company in the
   * path) and from requireCompanyAccess (company found from a record or the
   * body), so a handler that gates only on company access is still decided by
   * its declared permission. Under shadow it only compares (the declared
   * legacyRoles are today's answer). A platform super admin outside the company
   * keeps the legacy super-admin handling (Ruling I).
   */
  /**
   * Company access without logging (Ruling M): membership, plus under v2 an
   * active group assignment covering the company.
   */
  const companyReach = (user: SanitizedUser, companyId: string): boolean =>
    canAccessCompany(user, companyId)
    || (engine === 'v2' && store.authz.holdingCompanyIds(user.id).includes(companyId));

  /**
   * Tasks and projects asked for a company of a group with no register go to
   * the group (one workplace, owner 2026-12-09), marked for that company, when
   * the person works in the group; otherwise they stay where they were asked.
   */
  const placeWork = (req: AuthedRequest, payload: { companyId?: string; forCompanyId?: string }, leadOnly = false) => {
    const asked = payload.companyId!;
    const home = store.workHomeOf(asked);
    if (home === asked) return;
    // Only for a company the person works in, and never to a place where they couldn't make it.
    requireCompanyAccess(req, asked);
    if (!companyReach(req.user!, home)) return;
    if (leadOnly) {
      try { requireCompanyRole(req.user!, home, ['Admin', 'Manager']); } catch { return; }
    }
    payload.companyId = home;
    payload.forCompanyId = asked;
  };

  /** The companies a person reaches under the configured engine (see companyReach). */
  const accessibleCompanyIds = (user: SanitizedUser): string[] =>
    engine === 'v2'
      ? [...new Set([...getAccessibleCompanyIds(user), ...store.authz.holdingCompanyIds(user.id)])]
      : getAccessibleCompanyIds(user);

  const requireDeclaredKey = (req: AuthedRequest, companyId: string) => {
    if (engine === 'legacy' || !req.user) return;
    const decl = declOf(req);
    const key = catalogueKey(decl?.permission);
    if (!decl || !key) return;
    const user = req.user;
    if (!companyReach(user, companyId)) return; // the access check answers non-members
    // Today's answer: the declared role list, with the route's module on (the
    // evaluator's module lock is part of the v2 answer).
    const mapping = routeToPermission(req.method === 'HEAD' ? 'GET' : req.method, req.route?.path ?? req.path);
    const allowed = decideAccess(
      req, companyId,
      () => (decl.legacyRoles ? requireCompanyRole(user, companyId, [...decl.legacyRoles]) : true)
        && (!mapping || store.isModuleEnabled(companyId, mapping.module)),
      (eff) => can(eff, key, { companyId }).allowed,
      () => key,
    );
    if (engine !== 'v2') return;
    if (!allowed) throw forbidden(companyId, key);
    (req as DecidedRequest).authzDecided = true;
  };

  /**
   * One decision under the configured engine.
   *
   * legacy: `legacy()` decides. v2: `v2(effective)` decides. shadow: legacy
   * decides; v2 is computed beside it (in-process, synchronous) and a
   * disagreement is written to authz_divergence. A failure computing the shadow
   * answer never affects the response.
   */
  const decideAccess = (
    req: AuthedRequest,
    companyId: string,
    legacy: () => boolean,
    v2: (eff: Effective) => boolean,
    keyOf: () => string | undefined,
    routePrefix = '',
  ): boolean => {
    const user = req.user;
    if (!user) return false;
    if (engine === 'legacy') return legacy();
    if (engine === 'v2') return v2(effectiveFor(req));
    const legacyAllowed = legacy();
    try {
      const newAllowed = v2(effectiveFor(req));
      const key = keyOf();
      if (newAllowed !== legacyAllowed) {
        recordShadowDivergence(store, {
          userId: user.id, companyId, key: key ?? 'undeclared',
          route: `${routePrefix}${req.method} ${routePathOf(req) ?? req.path}`, legacyAllowed, newAllowed,
        });
        if (process.env.AUTHZ_DEBUG_SHADOW) {
          // eslint-disable-next-line no-console
          console.error(`[shadow] ${routePrefix}${req.method} ${routePathOf(req) ?? req.path} ${key} user=${user.email} legacy=${legacyAllowed} v2=${newAllowed}`);
        }
      }
    } catch (error) {
      logger.warn(`[authz] shadow comparison failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return legacyAllowed;
  };

  /** A refused permission: 403 { code: 'FORBIDDEN', permission, message }. */
  const forbidden = (companyId: string, key: string | undefined) => {
    const body = forbiddenBody(store, engine, companyId, key);
    return new HttpError(403, body.message, body.details);
  };

  /**
   * Whether the person holds a catalogue key in a company (HANDLER_CHECKED
   * keys and other in-handler checks). Under legacy the role list decides; no
   * role list means the route gate already gave today's answer (true).
   */
  const allowsKey = (
    req: AuthedRequest,
    companyId: string,
    key: string,
    legacyRoles?: readonly UserRole[],
    ctx: { ownerUserId?: string | null; amount?: number } = {},
  ): boolean => {
    markDecided(req, key);
    return decideAccess(
      req, companyId,
      () => (legacyRoles ? requireCompanyRole(req.user!, companyId, [...legacyRoles]) : true),
      (eff) => can(eff, key, { companyId, ...ctx }).allowed,
      () => key,
      `${key} @ `,
    );
  };

  const requirePermission = (
    req: AuthedRequest,
    companyId: string,
    key: string,
    legacyRoles?: readonly UserRole[],
    ctx: { ownerUserId?: string | null; amount?: number } = {},
  ): void => {
    if (!allowsKey(req, companyId, key, legacyRoles, ctx)) throw forbidden(companyId, key);
  };

  /**
   * Mask options for one call. `moduleLock`: the path is one the old field
   * rules (PAYROLL_PAY_READ, CONTACTS_PRICING_READ) were asked on, so a field
   * whose module is off stays hidden there as before; elsewhere modules never
   * hide a field. The company's switched-off modules are read once.
   */
  const maskOptions = (companyId: string, opts: FieldOpts): MaskOptions => {
    if (!opts.moduleLock) return { self: opts.self };
    const off = new Set(store.getDisabledModules(companyId));
    return { self: opts.self, moduleOn: (m) => !off.has(m) };
  };

  /**
   * A row without the sensitive properties the person may not see
   * (authz/mask.ts), read with the same Effective as the read filter (Ruling
   * D). `self`: the row is the person's own (their employee record, payslip).
   */
  const maskFor = <T>(req: AuthedRequest, companyId: string, entity: MaskEntity, row: T, opts: FieldOpts = {}): T =>
    mask(viewerOf(req), companyId, entity, row, maskOptions(companyId, opts));

  /** An activity event without metadata the person may not see (unit cost on item events...). */
  const maskEvent = <T extends { companyId: string; entityType: string; metadata?: Record<string, unknown> | null }>(req: AuthedRequest, event: T): T =>
    maskActivity(viewerOf(req), event.companyId, event, {});

  /** May the person see a sensitive field (CSV columns, files)? */
  const seesField = (req: AuthedRequest, companyId: string, field: SensitiveField, opts: FieldOpts = {}): boolean =>
    canViewField(viewerOf(req), companyId, field, maskOptions(companyId, opts));

  /**
   * Refuses a write of a sensitive field the person may not edit: 403
   * { code: 'FORBIDDEN', permission: 'field:<key>' }. Under legacy the route
   * gate already gave today's answer (no field check existed); shadow records
   * where v2 would refuse.
   */
  const requireFieldEdit = (req: AuthedRequest, companyId: string, field: SensitiveField): void => {
    const key = `field:${field}`;
    const allowed = decideAccess(req, companyId, () => true, (eff) => canEditField(eff, companyId, field), () => key, `${key} @ `);
    if (!allowed) throw forbidden(companyId, key);
  };

  /** requireFieldEdit for every sensitive field a body changes (`existing`: the record, or 'create'). */
  const requireFieldEdits = (
    req: AuthedRequest,
    companyId: string,
    entity: MaskEntity,
    body: Record<string, unknown> | null | undefined,
    existing?: object | 'create' | null,
  ): void => {
    for (const field of fieldsWritten(entity, body, existing as Record<string, unknown> | 'create' | null | undefined)) {
      requireFieldEdit(req, companyId, field);
    }
  };

  /**
   * Wraps the response so that, under v2, a success answer from a route whose
   * declared permission was never decided by can() becomes a 403 (logged once
   * per route). Error answers pass untouched.
   */
  const guardUndecided = (req: DecidedRequest, res: Response, key: string) => {
    const write = res.write.bind(res) as (...args: unknown[]) => boolean;
    const end = res.end.bind(res) as (...args: unknown[]) => Response;
    let checked = false;
    let refused = false;
    const check = (): boolean => {
      if (checked) return refused;
      checked = true;
      if (req.authzDecided || res.statusCode >= 400 || res.headersSent) return false;
      refused = true;
      errorOnce(`undecided ${req.method} ${routePathOf(req)}`, `[authz] ${req.method} ${routePathOf(req)} answered without deciding ${key}; refused under PERMISSIONS_ENGINE=v2. Gate it with requireCompanyAccess or requireCompanyRoles.`);
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.removeHeader('Content-Length');
      res.removeHeader('Content-Disposition');
      end(JSON.stringify({ message: 'You do not have permission to perform this action.', code: 'FORBIDDEN', permission: key }));
      return true;
    };
    (res as unknown as { write: unknown }).write = (...args: unknown[]) => (check() ? false : write(...args));
    (res as unknown as { end: unknown }).end = (...args: unknown[]) => (check() ? res : end(...args));
  };

  const authMiddleware = (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header) return next(new HttpError(401, 'Unauthorized'));
    const token = header.replace('Bearer ', '').trim();
    const found = store.getUserByToken(token);
    if (!found) return next(new HttpError(401, 'Unauthorized'));
    // A super admin works in every company without being added to it.
    const user = store.actingUser(found);
    req.user = user;

    // Refuse a switched-off module here, where the matched route and its
    // :companyId are both known, so no branch inside a handler can miss it.
    // Routes that find their company from a record are checked in
    // requireCompanyRoles, allowsRule and the project and task view checks.
    const routePath = req.route?.path;
    const companyParam = req.params?.companyId;
    if (routePath && companyParam) {
      const mapping = routeToPermission(req.method, routePath);
      if (mapping && !store.isModuleEnabled(companyParam, mapping.module)) return next(moduleOff(mapping.module));
      const feature = featureForRoute(routePath);
      if (feature && !store.isModuleEnabled(companyParam, feature)) return next(moduleOff(feature));
    }

    // Every route the API answers is declared in authz/route-registry.ts (a
    // test enforces it). One that is not never falls through to "allowed"
    // under v2; shadow only says so.
    if (engine !== 'legacy' && req.route) {
      const fullPath = routePathOf(req);
      const decl = declOf(req);
      if (!decl) {
        errorOnce(`undeclared ${req.method} ${fullPath}`, `[authz] undeclared route ${req.method} ${fullPath}: refused under PERMISSIONS_ENGINE=${engine}. Declare it in authz/route-registry.ts.`);
        if (engine === 'v2') return next(new HttpError(403, 'You do not have permission to perform this action.', { code: 'FORBIDDEN', permission: null }));
      } else if (catalogueKey(decl.permission)) {
        // The company is in the path: decide before the handler runs.
        if (companyParam) {
          try {
            requireDeclaredKey(req, companyParam);
          } catch (error) {
            return next(error);
          }
        }
        // Fail closed: under v2 a declared route that answers without its
        // permission having been decided (company found too late, or a gate
        // nobody wrote) is refused instead of served.
        if (engine === 'v2' && !user.isSuperAdmin) guardUndecided(req as DecidedRequest, _res, decl.permission);
      }
    }
    return next();
  };

  const withActor = <T>(req: AuthedRequest, fn: () => T): T =>
    store.runAsActor(
      req.user ? { userId: req.user.id, name: req.user.name } : undefined,
      fn,
    );

  // Auto-convert a contact to Client when a transaction is created for them
  const autoConvertContactToClient = (contactId: string | undefined, companyId: string) => {
    if (!contactId) return;
    const contact = store.getContactById(contactId);
    if (!contact || !store.sameContactBook(contact.companyId, companyId)) return;
    if (!contact.roles?.includes('Client')) {
      store.addContactRole(contactId, companyId, 'Client', 'Manual');
    }
    if (contact.leadStatus && contact.leadStatus !== 'Won') {
      store.updateContact(contactId, { leadStatus: 'Won', convertedToClientAt: new Date() });
    }
  };

  const requireAdmin = (req: AuthedRequest) => {
    if (!req.user || req.user.role !== 'Admin') {
      throw new HttpError(403, 'Admin access required.');
    }
  };

  // Platform-wide gate. Use for /admin/* routes, impersonation, cross-tenant
  // operations, and anything that should NEVER be available to a customer's
  // in-house Admin.
  const requireSuperAdmin = (req: AuthedRequest) => {
    if (!req.user || !req.user.isSuperAdmin) {
      throw new HttpError(403, 'Super-admin access required.');
    }
  };

  const requireCompanyAccess = (req: AuthedRequest, companyId: string) => {
    const user = req.user;
    // Ruling M: legacy = membership; v2 = membership or an active group
    // assignment covering the company (shadow logs where the two differ).
    const allowed = Boolean(user) && decideAccess(
      req, companyId,
      () => canAccessCompany(user!, companyId),
      () => canAccessCompany(user!, companyId) || store.authz.holdingCompanyIds(user!.id).includes(companyId),
      () => 'company.access',
    );
    if (!allowed) {
      throw new HttpError(403, 'You do not have access to this company.', { code: 'NO_COMPANY_ACCESS' });
    }
    // Every route block passes here (test: ungated routes), record routes included.
    requireFeatureOn(req, companyId);
    requireAcademyUnlocked(req, companyId);
    requireDeclaredKey(req, companyId);
    // A group with no register of its own holds no legal records (companies/umbrella.ts).
    if (writesLegalRecord(req.method, declOf(req)?.permission, declOf(req)?.path) && store.isUmbrellaCompany(companyId)) {
      throw new HttpError(400, UMBRELLA_REFUSAL);
    }
  };

  /**
   * TaskFlow Academy: in a real company, changes in a module stay locked until
   * the user finishes the mission that teaches it. Practice companies and super admins
   * are never gated. The locked set is worked out once per request.
   */
  const academyEnforce = options.academyEnforce
    ?? (process.env.NODE_ENV !== 'test' && process.env.ACADEMY_ENFORCE !== 'false');
  const requireAcademyUnlocked = (req: AuthedRequest, companyId: string) => {
    if (!academyEnforce) return;
    // Changes are what training gates. Reads stay open: other screens need
    // company details, people, custom fields and the currency, and the app
    // already shows a lock page instead of a locked module's own pages.
    if (req.method === 'GET' || req.method === 'HEAD') return;
    const user = req.user;
    if (!user || user.isSuperAdmin || store.isTrainingCompany(companyId)) return;
    // A company that switched the Academy off has no training locks.
    if (!store.isModuleEnabled(companyId, 'academy')) return;
    const mapping = routeToPermission(req.method, req.route?.path ?? req.path);
    if (!mapping) return;
    const cached = req as AuthedRequest & { academyLocked?: Set<string> };
    cached.academyLocked ??= new Set(academyLockedModules(store, user));
    if (!cached.academyLocked.has(mapping.module)) return;
    const mission = missionForModule(mapping.module);
    throw new HttpError(
      403,
      `Finish the "${mission?.title.en ?? 'Academy'}" mission in the Academy to use this.`,
      { code: 'ACADEMY_LOCKED', module: mapping.module, missionId: mission?.id ?? null },
    );
  };

  /** A practice company has exactly one member: its trainee. */
  const assertNoForeignPractice = (userId: string | null, companyIds: string[]) => {
    for (const companyId of new Set(companyIds)) {
      const company = store.getCompanyById(companyId);
      if (company?.isTraining && company.trainingOwnerUserId !== userId) {
        throw new HttpError(400, 'A practice company belongs to one trainee; nobody else can be added to it.');
      }
    }
  };

  /**
   * Decides a record-level rule (permissions/record-rules.ts).
   *
   * legacy and shadow: the role list the rule replaced decides (shadow also
   * records where v2 would answer differently). v2: the key the rule became, at
   * its minimum scope, or its sensitive-field switch (authz/engine.ts).
   */
  const allowsRule = (req: AuthedRequest, companyId: string, name: RecordRuleName, ctx: { amount?: number } = {}): boolean => {
    const user = req.user;
    if (!user) return false;
    const rule = RECORD_RULES[name];
    if (!store.isModuleEnabled(companyId, rule.module)) {
      options.onRuleDecision?.({ rule: name, companyId, userId: user.id, allowed: false });
      return false;
    }
    const routeKey = catalogueKey(declOf(req)?.permission);
    let ruleKey: string = name;
    const allowed = decideAccess(
      req, companyId,
      () => requireCompanyRole(user, companyId, [...rule.roles]),
      (eff) => {
        const answer = ruleAllowsV2(eff, name, companyId, routeKey, ctx);
        ruleKey = answer.key;
        return answer.allowed;
      },
      () => ruleKey,
      `rule ${name} @ `,
    );
    if (engine === 'v2') markDecided(req, ruleKey);
    options.onRuleDecision?.({ rule: name, companyId, userId: user.id, allowed });
    return allowed;
  };

  /**
   * Runs a change that may raise what a client owes, refusing it (409
   * CREDIT_LIMIT_EXCEEDED) if it takes them past their credit limit. Someone
   * allowed to override sends `overrideCreditLimit: true` to go ahead.
   * `change` must stay database-only (no emails, pushes, live signals or other
   * side effects): it may run twice, and the first, refused run is rolled back.
   */
  const creditGuard = <T>(req: AuthedRequest, companyId: string, clientId: string | undefined | null, change: () => T): T => {
    // invoices.override_credit may carry a limit: the most it lets a client go
    // past their credit limit (v2). The change runs in a transaction that
    // rolls back when refused, so it is retried with the override only once
    // the overage is known and allowed.
    const canOverride = (overage: number) => allowsRule(req, companyId, 'INVOICES_CREDIT_OVERRIDE', { amount: overage });
    const asked = Boolean(req.body && typeof req.body === 'object' && (req.body as Record<string, unknown>).overrideCreditLimit === true);
    try {
      return store.withinCreditLimit(clientId, change, { companyId });
    } catch (error) {
      if (!(error instanceof CreditLimitError)) throw error;
      const overage = Math.max(0, error.owed + error.adding - error.limit);
      const allowed = canOverride(overage);
      if (asked && allowed) return store.withinCreditLimit(clientId, change, { override: true, companyId });
      // The limit itself is the client_terms field.
      if (!seesField(req, companyId, 'client_terms')) {
        throw new HttpError(409, `${error.clientName} would go over their credit limit.`, {
          code: 'CREDIT_LIMIT_EXCEEDED', owed: error.owed, adding: error.adding, canOverride: allowed,
        });
      }
      throw new HttpError(409, error.message, {
        code: 'CREDIT_LIMIT_EXCEEDED', limit: error.limit, owed: error.owed, adding: error.adding, canOverride: allowed,
      });
    }
  };


  /** Company access plus a record rule, for routes registered outside this file. */
  const requireCompanyRule = (req: AuthedRequest, companyId: string, name: RecordRuleName): void => {
    requireCompanyAccess(req, companyId);
    if (!allowsRule(req, companyId, name)) {
      const v2 = RECORD_RULES[name].v2;
      const routeKey = catalogueKey(declOf(req)?.permission);
      const key = 'keys' in v2 ? (routeKey && (v2.keys as readonly string[]).includes(routeKey) ? routeKey : v2.keys[0]) : undefined;
      throw forbidden(companyId, key);
    }
  };

  /**
   * The route gate. legacy: the role list decides (unchanged). v2: the route's
   * declared permission (authz/route-registry.ts), or `key` where a handler
   * decides between several (approval decisions), asked with can(). A route
   * with no catalogue key is refused under v2 and logged. shadow: legacy
   * decides, v2 is compared.
   */
  const requireCompanyRoles = (
    req: AuthedRequest,
    companyId: string,
    roles: UserRole[],
    key?: string,
  ) => {
    requireCompanyAccess(req, companyId);
    const mapping = routeToPermission(req.method, req.route?.path ?? req.path);
    if (mapping) requireModuleOn(companyId, mapping.module);
    const declared = key ?? catalogueKey(declOf(req)?.permission);
    const allowed = decideAccess(
      req, companyId,
      () => requireCompanyRole(req.user!, companyId, roles),
      (eff) => {
        if (declared) return can(eff, declared, { companyId }).allowed;
        errorOnce(`nokey ${req.method} ${routePathOf(req) ?? req.path}`, `[authz] ${req.method} ${routePathOf(req) ?? req.path} has no declared permission for its role gate; refused under PERMISSIONS_ENGINE=${engine}.`);
        return false;
      },
      () => declared,
    );
    if (!allowed) throw forbidden(companyId, declared);
    if (engine === 'v2' && declared) (req as DecidedRequest).authzDecided = true;
  };

  /**
   * The route gate for a record of a contact book (companies/book.ts): it
   * passes where the person passes it in any company sharing the book (the
   * group, then each of its shared companies), a union of what they hold and
   * never more. Returns that company, whose rules then answer for masks and
   * visibility. A record of a company's own book: exactly requireCompanyRoles.
   */
  const requireBookRoles = (
    req: AuthedRequest,
    recordCompanyId: string,
    roles: UserRole[],
    opts: { key?: string; visibleContactId?: string; notFound?: string } = {},
  ): string => {
    const members = store.contactBookMembers(recordCompanyId);
    const candidates = members.length > 1 ? members : [recordCompanyId];
    let refusal: unknown;
    let hidden: unknown;
    for (const companyId of candidates) {
      try {
        requireCompanyRoles(req, companyId, roles, opts.key);
      } catch (error) {
        refusal ??= error;
        continue;
      }
      // With a contact: the company must also show it to this person (a private one stays private).
      if (opts.visibleContactId && !canSee(req, 'contacts', companyId, opts.visibleContactId)) {
        hidden ??= new HttpError(404, opts.notFound ?? 'Not found.');
        continue;
      }
      return companyId;
    }
    // Allowed somewhere but shown nowhere: it does not exist for them.
    throw hidden ?? refusal;
  };

  /**
   * One project, by the projects rule of authz/visible.ts (Public or a member
   * of my reach, every one at company scope; nothing without projects.view).
   */
  const canViewProject = (req: AuthedRequest, project: Pick<Project, 'id' | 'companyId'>): boolean => {
    if (!store.isModuleEnabled(project.companyId, 'projects')) return false;
    return canSee(req, 'projects', project.companyId, project.id);
  };

  const requireProjectViewAccess = (req: AuthedRequest, project: Project) => {
    requireCompanyAccess(req, project.companyId);
    requireModuleOn(project.companyId, 'projects');
    if (!canViewProject(req, project)) {
      throw new HttpError(403, 'You do not have access to this project.');
    }
  };

  /**
   * One task, by the tasks rule of authz/visible.ts: company scope every task;
   * below it, assigned within my reach or in a project I can see. A private
   * task is only its owner's and assignees' (the platform super admin keeps
   * access for support). Company scoping is enforced by the callers.
   */
  const canViewTask = (req: AuthedRequest, task: { id: string; companyId: string }): boolean => {
    if (!store.isModuleEnabled(task.companyId, 'tasks')) return false;
    return canSee(req, 'tasks', task.companyId, task.id, { platformSupport: Boolean(req.user!.isSuperAdmin) });
  };

  const requireTaskViewAccess = (
    req: AuthedRequest,
    task: { id: string; companyId: string },
  ) => {
    requireCompanyAccess(req, task.companyId);
    requireModuleOn(task.companyId, 'tasks');
    if (!canViewTask(req, task)) {
      throw new HttpError(403, 'You do not have access to this task.');
    }
  };

  /**
   * Members by the usual rule, or a guest assignee (spec 2026-11-30 §6.2):
   * someone of another company of the group assigned to this task. True for a
   * guest. `hide`: a member who can't see the task gets 404, as the route did.
   */
  const requireTaskWork = (req: AuthedRequest, task: Task, opts: { hide?: boolean } = {}): boolean => {
    if (companyReach(req.user!, task.companyId) || !store.isGuestAssignee(req.user!, task)) {
      if (!opts.hide) {
        requireTaskViewAccess(req, task);
        return false;
      }
      requireCompanyAccess(req, task.companyId);
      if (!canViewTask(req, task)) throw new HttpError(404, 'Task not found.');
      return false;
    }
    requireFeatureOn(req, task.companyId);
    requireAcademyUnlocked(req, task.companyId);
    // The rule above decided this request; there is no company role to ask.
    (req as DecidedRequest).authzDecided = true;
    return true;
  };

  /** What a guest is shown of a task: the work, with the names of its company and project. */
  const showGuest = (task: Task) => {
    // Names of the people on the task: its assignees and whoever commented.
    const ids = new Set([...(task.assignedUserIds ?? []), ...store.listCommentsByTask(task.id).map((c) => c.userId)]);
    const people = [...ids].flatMap((id) => {
      const u = store.getUserById(id);
      return u ? [{ id: u.id, name: u.name, nameAr: u.nameAr, nameEn: u.nameEn, avatar: u.avatar ?? null }] : [];
    });
    return {
      ...guestTask(task, store.getCompanyById(task.companyId)?.name ?? '', task.projectId ? store.getProjectById(task.projectId)?.name ?? null : null),
      people,
    };
  };

  /** Task assignees: the company's people or its group's. Someone already on the task stays, even after a split. */
  const ensureAssignable = (userIds: string[], companyId: string, already: readonly string[] = []) => {
    const own = new Set(store.getUsersByCompany(companyId).map((user) => user.id));
    // A super admin can be given work in any company.
    const fresh = userIds.filter((id) => !own.has(id) && !already.includes(id) && !store.platformReach(id).includes(companyId));
    if (!fresh.length) return;
    const group = new Set(store.groupPeople(companyId).map((user) => user.id));
    if (fresh.some((id) => !group.has(id))) throw new HttpError(400, 'assignedUserIds: choose people from this company or its group.');
  };

  const requireRecordSupportAccess = (
    req: AuthedRequest,
    companyId: string,
    entityType: RecordEntityType,
    entityId: string,
    /** The permission for records other than tasks and projects, where the route declares none of its own (per_record). */
    key?: string,
    /** Reading only: a task's guest assignee may see its files. */
    opts: { guest?: boolean } = {},
  ) => {
    if (opts.guest && entityType === 'task') {
      const task = store.getTaskById(entityId);
      if (task && task.companyId === companyId && !companyReach(req.user!, companyId) && store.isGuestAssignee(req.user!, task)) {
        requireTaskWork(req, task);
        return;
      }
    }
    requireCompanyAccess(req, companyId);
    const recordModule = RECORD_ENTITY_MODULES[entityType];
    if (recordModule) requireModuleOn(companyId, recordModule);
    if (entityType === 'project') {
      const project = store.getProjectById(entityId);
      if (!project || project.companyId !== companyId) {
        throw new HttpError(404, 'Project not found.');
      }
      requireProjectViewAccess(req, project);
      return;
    }
    if (entityType === 'task') {
      const task = store.getTaskById(entityId);
      if (!task || task.companyId !== companyId) {
        throw new HttpError(404, 'Task not found.');
      }
      requireTaskViewAccess(req, task);
      return;
    }
    requireCompanyRoles(req, companyId, companyManagementRoles, key);
    // A campaign can be private to its people: so are its files.
    if (entityType === 'campaign' && !library.recordAllows(req, { companyId, entityType, entityId }, library.recordOf(entityType, entityId), true)) {
      throw new HttpError(404, 'Campaign not found.');
    }
  };

  const ensureUsersBelongToCompany = (userIds: string[], companyId: string, fieldName: string) => {
    if (!userIds.length) return;
    const allowed = new Set(store.getUsersByCompany(companyId).map((user) => user.id));
    const invalidUserId = userIds.find((userId) => !allowed.has(userId));
    if (invalidUserId) {
      throw new HttpError(
        400,
        `${fieldName} contains user ${invalidUserId}, which does not belong to company ${companyId}.`,
      );
    }
  };

  const ensureClientBelongsToCompany = (clientId: string | undefined, companyId: string) => {
    if (!clientId) return;
    const client = store.getClientById(clientId);
    // A client of the company's book (the group's, when it shares the group's work).
    if (!client || !store.sameContactBook(client.companyId, companyId)) {
      throw new HttpError(400, `Client ${clientId} does not belong to company ${companyId}.`);
    }
  };

  /** A project's people: of its company, or of any company whose work lives in it (one workplace). */
  const ensureWorkMembers = (userIds: string[], companyId: string, fieldName: string) => {
    if (!userIds.length) return;
    const allowed = new Set(store.workCompaniesOf(companyId).flatMap((id) => store.getUsersByCompany(id).map((user) => user.id)));
    const invalidUserId = userIds.find((userId) => !allowed.has(userId) && !store.platformReach(userId).includes(companyId));
    if (invalidUserId) throw new HttpError(400, `${fieldName} contains user ${invalidUserId}, which does not belong to company ${companyId}.`);
  };

  /** A project's client: of its company, or of a company whose work lives in it. */
  const ensureWorkClient = (clientId: string | undefined, companyId: string) => {
    if (!clientId) return;
    const client = store.getClientById(clientId);
    if (!client || !store.workCompaniesOf(companyId).includes(client.companyId)) {
      throw new HttpError(400, `Client ${clientId} does not belong to company ${companyId}.`);
    }
  };

  const ensureProjectBelongsToCompany = (projectId: string, companyId: string) => {
    const project = store.getProjectById(projectId);
    if (!project || project.companyId !== companyId) {
      throw new HttpError(400, `Project ${projectId} does not belong to company ${companyId}.`);
    }
    return project;
  };

  const ensureTaskIdsBelongToCompany = (taskIds: string[], companyId: string) => {
    taskIds.forEach((taskId) => {
      const task = store.getTaskById(taskId);
      // A company's work may live in its group (one workplace): an invoice of the company still bills it.
      if (!task || (task.companyId !== companyId && task.companyId !== store.workHomeOf(companyId))) {
        throw new HttpError(400, `Task ${taskId} does not belong to company ${companyId}.`);
      }
    });
  };

  const ensureLedgerAccountBelongsToCompany = (
    accountId: string | undefined,
    companyId: string,
  ) => {
    if (!accountId) return;
    const account = store.getLedgerAccountById(accountId);
    if (!account || account.companyId !== companyId) {
      throw new HttpError(
        400,
        `Ledger account ${accountId} does not belong to company ${companyId}.`,
      );
    }
  };

  const ensureSupplierBelongsToCompany = (
    supplierId: string | undefined,
    companyId: string,
  ) => {
    if (!supplierId) return undefined;
    const supplier = store.getSupplierById(supplierId);
    if (!supplier || !store.sameContactBook(supplier.companyId, companyId)) {
      throw new HttpError(400, `Supplier ${supplierId} does not belong to company ${companyId}.`);
    }
    return supplier;
  };

  // Stock locations must be a registered, active warehouse (enforce mode).
  const ensureActiveWarehouse = (companyId: string, name: string | undefined, field = 'location') => {
    const value = (name ?? '').trim();
    if (!value) throw new HttpError(400, `A ${field} (warehouse) is required.`);
    if (!store.isActiveWarehouse(companyId, value)) {
      throw new HttpError(400, `"${value}" is not an active warehouse. Create it under Warehouses first.`);
    }
  };

  const ensurePurchaseItemsBelongToCompany = (
    items: PurchaseOrderLineItem[],
    companyId: string,
  ) => {
    items.forEach((item, index) => {
      if (item.inventoryItemId) {
        const inventoryItem = store.getInventoryItemById(item.inventoryItemId);
        if (!inventoryItem || inventoryItem.companyId !== companyId) {
          throw new HttpError(
            400,
            `items[${index}].inventoryItemId does not belong to company ${companyId}.`,
          );
        }
        if (inventoryItem.archivedAt) {
          throw new HttpError(400, `${inventoryItem.name} is archived. Restore it before ordering it again.`);
        }
      }
      if (item.sku) {
        const inventoryItem = store.getInventoryItemBySku(companyId, item.sku);
        if (!inventoryItem) {
          throw new HttpError(
            400,
            `items[${index}].sku does not exist in company ${companyId} inventory.`,
          );
        }
      }
    });
  };

  const ensureSalesItemsBelongToCompany = (
    items: SalesOrderLineItem[],
    companyId: string,
  ) => {
    items.forEach((item, index) => {
      if (!item.inventoryItemId && !item.sku) return;
      const inventoryItem = item.inventoryItemId
        ? store.getInventoryItemById(item.inventoryItemId)
        : item.sku
          ? store.getInventoryItemBySku(companyId, item.sku)
          : undefined;
      if (!inventoryItem || inventoryItem.companyId !== companyId) {
        throw new HttpError(
          400,
          `items[${index}] must reference inventory in company ${companyId}.`,
        );
      }
      if (inventoryItem.archivedAt) {
        throw new HttpError(400, `${inventoryItem.name} is archived. Restore it before selling it again.`);
      }
    });
  };

  const ensurePurchaseOrderBelongsToCompany = (purchaseOrderId: string | undefined, companyId: string) => {
    if (!purchaseOrderId) return undefined;
    const order = store.getPurchaseOrderById(purchaseOrderId);
    if (!order || order.companyId !== companyId) {
      throw new HttpError(
        400,
        `Purchase order ${purchaseOrderId} does not belong to company ${companyId}.`,
      );
    }
    return order;
  };

  const ensureJournalLinesBelongToCompany = (
    lines: JournalEntryLine[],
    companyId: string,
  ) => {
    lines.forEach((line, index) => {
      ensureLedgerAccountBelongsToCompany(line.accountId, companyId);
      if (line.debit < 0 || line.credit < 0) {
        throw new HttpError(
          400,
          `lines[${index}] must not contain negative debit or credit values.`,
        );
      }
    });

    const nonZeroLines = lines.filter((line) => line.debit > 0 || line.credit > 0);
    if (!nonZeroLines.length) {
      throw new HttpError(400, 'lines must contain at least one non-zero row.');
    }

    const totals = nonZeroLines.reduce(
      (acc, line) => ({
        debit: acc.debit + line.debit,
        credit: acc.credit + line.credit,
      }),
      { debit: 0, credit: 0 },
    );

    if (Math.abs(totals.debit - totals.credit) > 0.005) {
      throw new HttpError(400, 'Journal entry is unbalanced. Debits must equal credits.');
    }
  };

  /**
   * Refuses roles whose built-in group an administrator deleted in that
   * company. Assigning one would give the person a role that grants nothing
   * and matches no group.
   */
  const assertRolesAvailable = (assignments: CompanyRoleAssignment[]) => {
    const unavailable = assignments.find(
      (assignment) => !store.isRoleAvailable(assignment.companyId, assignment.role),
    );
    if (unavailable) {
      throw new HttpError(
        400,
        `The ${unavailable.role} role is no longer offered in this company, because its built-in group was deleted.`,
      );
    }
  };

  /** Who is a super admin, and what the standard roles hold: the platform owner's to decide. */
  const requirePlatformControl = (req: AuthedRequest) => {
    if (!store.controlsPlatform(req.user!)) {
      throw new HttpError(403, 'Only the platform owner can do this.', { code: 'PLATFORM_OWNER_ONLY' });
    }
  };

  /** The platform owner's account is theirs alone, whoever asks. */
  const requireNotOwner = (req: AuthedRequest, existing: SanitizedUser) => {
    if (existing.isPlatformOwner && req.user!.id !== existing.id) {
      throw new HttpError(403, 'Only the platform owner can change their own account.', { code: 'PLATFORM_OWNER' });
    }
  };

  /** Companies whose people the caller may see: where they administer or manage. */
  const userAdminCompanyIds = (req: AuthedRequest): Set<string> =>
    new Set(accessibleCompanyIds(req.user!).filter((companyId) => allowsRule(req, companyId, 'USERS_WRITE')));

  /**
   * A user as seen from some companies only: their assignments elsewhere are
   * left out, so a company admin never learns where else someone works.
   */
  const scopeUserToCompanies = <U extends { companyIds: string[]; companyRoles?: CompanyRoleAssignment[]; role: UserRole }>(
    user: U,
    visible: Set<string>,
  ): U | undefined => {
    const roles = (user.companyRoles && user.companyRoles.length
      ? user.companyRoles
      : user.companyIds.map((companyId) => ({ companyId, role: user.role }))) as CompanyRoleAssignment[];
    const shown = roles.filter((assignment) => visible.has(assignment.companyId));
    if (!shown.length) return undefined;
    return { ...user, companyIds: shown.map((a) => a.companyId), companyRoles: shown, role: shown[0].role };
  };

  const assertUserManagementPermission = (
    req: AuthedRequest,
    assignments: CompanyRoleAssignment[],
  ) => {
    const actor = req.user!;
    // Only the platform super admin manages users across companies. Everyone
    // else, whatever their primary role, manages users only in the companies
    // they administer or manage.
    if (actor.isSuperAdmin) return;
    // Someone in no company at all belongs to the platform, not to a company admin.
    if (!assignments.length) throw new HttpError(403, 'Only the super admin can manage this user.', { code: 'SUPER_ADMIN_ONLY' });
    const invalidCompany = assignments.find(
      (assignment) => !allowsRule(req, assignment.companyId, 'USERS_WRITE'),
    );
    if (invalidCompany) {
      throw new HttpError(403, 'You can only manage users in companies you administer or manage.', { code: 'USER_OUTSIDE_COMPANY' });
    }
    const elevatedAssignment = assignments.find(
      (assignment) =>
        assignment.role !== 'Employee'
        && !allowsRule(req, assignment.companyId, 'ADMINISTRATION'),
    );
    if (elevatedAssignment) {
      throw new HttpError(
        403,
        'Only company admins can assign Admin, Manager, or Accountant roles in that company.',
        { code: 'ROLE_ASSIGN_FORBIDDEN' },
      );
    }
  };

  /**
   * v2: giving someone a standard role through the user form follows the
   * People screen's rule, no higher than me, against that role's grants
   * (authz/routes.ts requireWithin). Legacy and shadow: unchanged.
   */
  const assertRolesWithin = (req: AuthedRequest, assignments: CompanyRoleAssignment[]) => {
    if (engine !== 'v2' || req.user!.isSuperAdmin) return;
    for (const assignment of assignments) {
      const role = store.authz.systemRole(assignment.companyId, String(assignment.role).toLowerCase());
      if (!role) continue;
      const content = store.authz.roleContent(role.id);
      const excess = beyondDetail(viewerOf(req).byCompany.get(assignment.companyId), content.grants, content.fields);
      if (excess.length) throw higherThanYou(excess);
    }
  };

  const parseUserPayload = (
    body: unknown,
    options: { partial?: boolean } = {},
  ): Partial<{
    name: string;
    nameAr: string;
    nameEn: string;
    email: string;
    role: UserRole;
    companyIds: string[];
    companyRoles: CompanyRoleAssignment[];
    positionId?: string;
    avatar?: string;
    password: string;
    isSuperAdmin?: boolean;
    commissionEligible?: boolean;
    defaultCommissionRate?: number;
    defaultCommissionBasis?: import('./types').CommissionBasis;
    costRatePerHour?: number;
  }> => {
    const record = asRecord(body, 'body');
    const partial = Boolean(options.partial);
    const companyRoles = record.companyRoles
      ? parseCompanyRoles(record.companyRoles)
      : undefined;
    const companyIds = record.companyIds
      ? stringArray(record.companyIds, 'companyIds')
      : companyRoles?.map((assignment) => assignment.companyId);
    const sides = parseNameSides(record);
    const payload = {
      // A form may send only the two sides; `name` then comes from them.
      name: record.name !== undefined || (!partial && (sides.nameAr || sides.nameEn))
        ? requiredString(nameOf(record), 'name', { min: 2 })
        : undefined,
      ...sides,
      email: record.email !== undefined ? requiredString(record.email, 'email', { min: 3 }) : undefined,
      role: record.role !== undefined ? enumValue(record.role, 'role', userRoles) : undefined,
      companyIds,
      companyRoles,
      positionId: optionalString(record.positionId),
      avatar: optionalString(record.avatar),
      password:
        record.password !== undefined
          ? requiredString(record.password, 'password', { min: 6 })
          : partial
            ? undefined
            : defaultPassword(),
      isSuperAdmin:
        record.isSuperAdmin !== undefined
          ? Boolean(record.isSuperAdmin)
          : undefined,
      commissionEligible:
        record.commissionEligible !== undefined
          ? Boolean(record.commissionEligible)
          : undefined,
      defaultCommissionRate:
        record.defaultCommissionRate !== undefined
          ? optionalNumber(record.defaultCommissionRate) ?? undefined
          : undefined,
      defaultCommissionBasis:
        record.defaultCommissionBasis !== undefined
          ? (enumValue(record.defaultCommissionBasis, 'defaultCommissionBasis', commissionBases) as import('./types').CommissionBasis)
          : undefined,
      costRatePerHour:
        record.costRatePerHour !== undefined
          ? optionalNumber(record.costRatePerHour) ?? undefined
          : undefined,
    };

    if (!partial) {
      if (!payload.name || !payload.email || !payload.companyRoles?.length) {
        throw new HttpError(400, 'name, email, and companyRoles are required.');
      }
    }
    return payload;
  };

  const uploadedImage = (value: unknown, fieldName: string): string => {
    const image = String(value || '');
    if (!image) return '';
    if (!image.startsWith('data:image/')) {
      throw new HttpError(400, `${fieldName} must be an uploaded image.`);
    }
    if (image.length > 2_800_000) {
      throw new HttpError(400, `${fieldName} exceeds the 2 MB upload limit.`);
    }
    return image;
  };

  const parseProjectPayload = (body: unknown, options: { partial?: boolean } = {}) => {
    const record = asRecord(body, 'body');
    const partial = Boolean(options.partial);
    const sides = parseNameSides(record);
    const payload = {
      name: record.name !== undefined || (!partial && (sides.nameAr || sides.nameEn))
        ? requiredString(nameOf(record), 'name', { min: 2 })
        : undefined,
      ...sides,
      description: record.description !== undefined ? optionalString(record.description) : undefined,
      color: record.color !== undefined ? optionalString(record.color) : undefined,
      companyId: record.companyId !== undefined ? requiredString(record.companyId, 'companyId') : undefined,
      visibility:
        record.visibility !== undefined
          ? enumValue(record.visibility, 'visibility', ['Public', 'Private'])
          : undefined,
      memberIds: record.memberIds !== undefined ? stringArray(record.memberIds, 'memberIds') : undefined,
      clientId: record.clientId !== undefined ? optionalString(record.clientId) : undefined,
      status: record.status !== undefined ? enumValue(record.status, 'status', projectStatuses) : undefined,
      priority: record.priority !== undefined ? enumValue(record.priority, 'priority', projectPriorities) : undefined,
      // null or '' clears; undefined keeps.
      startDate: record.startDate === undefined ? undefined : record.startDate === null || record.startDate === '' ? null : optionalDateInput(record.startDate) ?? null,
      endDate: record.endDate === undefined ? undefined : record.endDate === null || record.endDate === '' ? null : optionalDateInput(record.endDate) ?? null,
      budget: record.budget === undefined ? undefined : record.budget === null || record.budget === '' ? null : optionalNumber(record.budget) ?? null,
    };
    if (!partial && (!payload.name || !payload.companyId || !payload.visibility)) {
      throw new HttpError(400, 'name, companyId, and visibility are required.');
    }
    if (payload.budget !== undefined && payload.budget !== null && payload.budget < 0) {
      throw new HttpError(400, 'The budget can not be negative.');
    }
    return payload;
  };

  /** A task's stage must be one of its own project's stages. */
  const ensureMilestoneInProject = (milestoneId: string | null | undefined, projectId: string | null | undefined) => {
    if (!milestoneId) return;
    const stage = store.projectPlan.milestone(milestoneId);
    if (!stage || stage.projectId !== projectId) throw new HttpError(400, 'That stage is not in this project.');
  };

  const parseTaskPayload = (body: unknown, options: { partial?: boolean } = {}) => {
    const record = asRecord(body, 'body');
    const partial = Boolean(options.partial);
    const payload = {
      title: record.title !== undefined ? requiredString(record.title, 'title', { min: 2 }) : undefined,
      description: record.description !== undefined ? optionalString(record.description) : undefined,
      status:
        record.status !== undefined
          ? enumValue(record.status, 'status', taskStatuses)
          : undefined,
      priority:
        record.priority !== undefined
          ? enumValue(record.priority, 'priority', taskPriorities)
          : undefined,
      createdAt: record.createdAt !== undefined ? requiredDateInput(record.createdAt, 'createdAt') : undefined,
      dueDate: record.dueDate !== undefined ? optionalDateInput(record.dueDate) : undefined,
      startDate:
        record.startDate === undefined ? undefined : record.startDate === null || record.startDate === '' ? null : optionalDateInput(record.startDate),
      milestoneId:
        record.milestoneId === undefined ? undefined : record.milestoneId === null || record.milestoneId === '' ? null : optionalString(record.milestoneId),
      // Minutes; null or '' clears, undefined keeps.
      estimateMinutes:
        record.estimateMinutes === undefined ? undefined : record.estimateMinutes === null || record.estimateMinutes === '' ? null : optionalNumber(record.estimateMinutes),
      assignedUserIds:
        record.assignedUserIds !== undefined
          ? stringArray(record.assignedUserIds, 'assignedUserIds')
          : undefined,
      tags: record.tags !== undefined ? stringArray(record.tags, 'tags') : undefined,
      companyId: record.companyId !== undefined ? requiredString(record.companyId, 'companyId') : undefined,
      // Optional, three-way: omitted (undefined) keeps the existing project on
      // update; an explicit empty string/null clears it (no project); otherwise
      // it's the chosen project id.
      projectId: record.projectId === undefined ? undefined : (optionalString(record.projectId) ?? ''),
      color: record.color !== undefined ? optionalString(record.color) : undefined,
      dependencies:
        record.dependencies !== undefined ? stringArray(record.dependencies, 'dependencies') : undefined,
      parentTaskId: record.parentTaskId !== undefined ? optionalString(record.parentTaskId) : undefined,
      isPrivate: record.isPrivate !== undefined ? optionalBoolean(record.isPrivate) : undefined,
      recurrence:
        record.recurrence === undefined
          ? undefined
          : record.recurrence === null || record.recurrence === ''
            ? null
            : enumValue(record.recurrence, 'recurrence', taskRecurrences),
      invoiceImage: record.invoiceImage !== undefined ? optionalString(record.invoiceImage) : undefined,
      invoiceVendor: record.invoiceVendor !== undefined ? optionalString(record.invoiceVendor) : undefined,
      invoiceNumber: record.invoiceNumber !== undefined ? optionalString(record.invoiceNumber) : undefined,
      invoiceAmount:
        record.invoiceAmount !== undefined ? optionalNumber(record.invoiceAmount) : undefined,
      invoiceDate: record.invoiceDate !== undefined ? optionalDateInput(record.invoiceDate) : undefined,
      generatedInvoiceId:
        record.generatedInvoiceId !== undefined ? optionalString(record.generatedInvoiceId) : undefined,
    };
    if (!partial && (!payload.title || !payload.priority || !payload.companyId)) {
      throw new HttpError(400, 'title, priority, and companyId are required.');
    }
    if (payload.startDate && payload.dueDate && Date.parse(payload.startDate) > Date.parse(payload.dueDate)) {
      throw new HttpError(400, 'The start date must be on or before the due date.');
    }
    if (payload.estimateMinutes != null && (!Number.isInteger(payload.estimateMinutes) || payload.estimateMinutes < 1 || payload.estimateMinutes > 60000)) {
      throw new HttpError(400, 'The estimate is a whole number of minutes, up to 1000 hours.');
    }
    return payload;
  };

  const parseInvoicePayload = (body: unknown, options: { partial?: boolean } = {}) => {
    const record = asRecord(body, 'body');
    const partial = Boolean(options.partial);
    const payload = {
      invoiceNumber:
        record.invoiceNumber !== undefined
          ? requiredString(record.invoiceNumber, 'invoiceNumber')
          : undefined,
      companyId: record.companyId !== undefined ? requiredString(record.companyId, 'companyId') : undefined,
      clientId: record.clientId !== undefined ? requiredString(record.clientId, 'clientId') : undefined,
      contactId: record.contactId !== undefined ? optionalString(record.contactId) : undefined,
      salesOrderId: record.salesOrderId !== undefined ? optionalString(record.salesOrderId) : undefined,
      templateId: record.templateId !== undefined ? optionalString(record.templateId) : undefined,
      issueDate: record.issueDate !== undefined ? requiredDateInput(record.issueDate, 'issueDate') : undefined,
      dueDate: record.dueDate !== undefined ? requiredDateInput(record.dueDate, 'dueDate') : undefined,
      lineItems: record.lineItems !== undefined ? parseInvoiceLineItems(record.lineItems) : undefined,
      status:
        record.status !== undefined
          ? enumValue(record.status, 'status', invoiceStatuses)
          : undefined,
      notes: record.notes !== undefined ? optionalString(record.notes) : undefined,
      clientPoNumber: record.clientPoNumber !== undefined ? (optionalString(record.clientPoNumber)?.trim() ?? '') : undefined,
      currency: record.currency !== undefined ? optionalString(record.currency) : undefined,
      exchangeRate: record.exchangeRate !== undefined ? optionalNumber(record.exchangeRate) : undefined,
      taxRate: record.taxRate !== undefined ? optionalNumber(record.taxRate) : undefined,
      sentAt: record.sentAt !== undefined ? optionalDateInput(record.sentAt) : undefined,
      paidAt: record.paidAt !== undefined ? optionalDateInput(record.paidAt) : undefined,
    };
    if (
      !partial
      && (!payload.companyId || !payload.clientId || !payload.issueDate || !payload.dueDate || !payload.lineItems)
    ) {
      throw new HttpError(
        400,
        'companyId, clientId, issueDate, dueDate, and lineItems are required.',
      );
    }
    return payload;
  };

  const parseInvoiceTemplatePayload = (body: unknown, options: { partial?: boolean } = {}) => {
    const record = asRecord(body, 'body');
    const partial = Boolean(options.partial);
    const payload = {
      name: record.name !== undefined ? requiredString(record.name, 'name', { min: 2 }) : undefined,
      docType:
        record.docType !== undefined
          ? enumValue(record.docType, 'docType', templateDocTypes)
          : undefined,
      layout:
        record.layout !== undefined
          ? enumValue(record.layout, 'layout', invoiceTemplateLayouts)
          : undefined,
      isDefault: record.isDefault !== undefined ? optionalBoolean(record.isDefault) : undefined,
      followsIdentity: record.followsIdentity !== undefined ? optionalBoolean(record.followsIdentity) : undefined,
      primaryColor: record.primaryColor !== undefined ? requiredString(record.primaryColor, 'primaryColor') : undefined,
      accentColor: record.accentColor !== undefined ? requiredString(record.accentColor, 'accentColor') : undefined,
      // Asset/text fields are clearable: a present-but-empty value (null or '')
      // means "remove it" and must persist as null, NOT be dropped as "no change".
      logoUrl: record.logoUrl !== undefined ? (optionalString(record.logoUrl) ?? null) : undefined,
      headerImageUrl: record.headerImageUrl !== undefined ? (optionalString(record.headerImageUrl) ?? null) : undefined,
      footerImageUrl: record.footerImageUrl !== undefined ? (optionalString(record.footerImageUrl) ?? null) : undefined,
      letterheadPdfUrl:
        record.letterheadPdfUrl !== undefined ? (optionalString(record.letterheadPdfUrl) ?? null) : undefined,
      letterheadImageUrl:
        record.letterheadImageUrl !== undefined ? (optionalString(record.letterheadImageUrl) ?? null) : undefined,
      stampUrl: record.stampUrl !== undefined ? (optionalString(record.stampUrl) ?? null) : undefined,
      signatureUrl: record.signatureUrl !== undefined ? (optionalString(record.signatureUrl) ?? null) : undefined,
      signatureLabel: record.signatureLabel !== undefined ? (optionalString(record.signatureLabel) ?? null) : undefined,
      columns: record.columns !== undefined ? parseInvoiceColumns(record.columns) : undefined,
      bankAccounts: record.bankAccounts !== undefined ? parseBankAccounts(record.bankAccounts) : undefined,
      qrEnabled: record.qrEnabled !== undefined ? optionalBoolean(record.qrEnabled) : undefined,
      qrPosition:
        record.qrPosition !== undefined
          ? enumValue(record.qrPosition, 'qrPosition', ['left', 'center', 'right'] as const)
          : undefined,
      sectionBreaks: record.sectionBreaks !== undefined ? parseSectionBreaks(record.sectionBreaks) : undefined,
      doc: record.doc !== undefined ? (record.doc === null ? undefined : record.doc) : undefined,
      paymentInstructions:
        record.paymentInstructions !== undefined ? optionalString(record.paymentInstructions) : undefined,
      terms: record.terms !== undefined ? optionalString(record.terms) : undefined,
      footerNote: record.footerNote !== undefined ? optionalString(record.footerNote) : undefined,
      watermarkEnabled:
        record.watermarkEnabled !== undefined ? optionalBoolean(record.watermarkEnabled) : undefined,
      watermarkText: record.watermarkText !== undefined ? optionalString(record.watermarkText) : undefined,
      watermarkOpacity:
        record.watermarkOpacity !== undefined ? optionalNumber(record.watermarkOpacity) : undefined,
      showCompanyAddress:
        record.showCompanyAddress !== undefined ? optionalBoolean(record.showCompanyAddress) : undefined,
      showTaxId: record.showTaxId !== undefined ? optionalBoolean(record.showTaxId) : undefined,
    };
    if (
      !partial
      && (!payload.name || !payload.layout || !payload.primaryColor || !payload.accentColor)
    ) {
      throw new HttpError(400, 'name, layout, primaryColor, and accentColor are required.');
    }
    if (payload.doc !== undefined) {
      const docErrors = validateInvoiceDoc(payload.doc);
      if (docErrors.length > 0) {
        throw new HttpError(400, `Invalid invoice document: ${docErrors.join(' ')}`);
      }
    }
    if (!partial) return payload;
    return Object.fromEntries(
      Object.entries(payload).filter(([, value]) => value !== undefined),
    ) as typeof payload;
  };

  // What route modules (src/routes) get from here: the store and the guards above.
  // Text of files and generated documents, for library search and the assistant.
  // resolveDocumentContext is defined further down; it is only called after start-up.
  const documentText = new DocumentTextIndex(store, (doc) => resolveDocumentContext(doc), logger, options.ocr === null ? undefined : options.ocr ?? (process.env.NODE_ENV === 'test' ? undefined : serverOcr));
  if (options.documentTextBackfill ?? process.env.NODE_ENV !== 'test') {
    setTimeout(() => { void documentText.backfill(); }, 3000).unref();
  }
  /** Who may open a library file: private files, sections with their own list (documents/library-guard.ts). */
  const library = createLibraryGuard({ store, requireCompanyAccess, requireModuleOn, allowsKey, canSee, canViewProject, canViewTask });
  const routeContext: RouteContext = {
    documentText, library,
    store, permissionsEngine: engine, authMiddleware, requireCompanyAccess, requireCompanyRoles, allowsRule, allowsKey, requirePermission, forbidden, withActor, viewerOf, maskFor, maskEvent, seesField, requireFieldEdit, requireFieldEdits, canSee, canViewProject, canViewTask, requireTaskWork, showGuest, ensureClientBelongsToCompany, ensureWorkClient, parseInvoiceLineItems,
    requireSuperAdmin, ensureSalesItemsBelongToCompany, accessibleCompanyIds, logger, uploadedImage, parseSalesOrderItems,
  };
  const sendPasswordLink = makePasswordLinkSender(store, options.sendPasswordEmail ?? sendPasswordEmail, logger);

  app.get(
    '/health',
    handler((_req, res) => {
      res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        seedOnEmpty: options.seedOnEmpty ?? process.env.SEED_ON_EMPTY !== 'false',
        allowSeedReset,
        migrations: store.getAppliedMigrationIds(),
      });
    }),
  );

  // Public, unauthenticated read-only view of an invoice (the QR code target).
  // Invoice ids are random UUIDs, so they're not enumerable.
  app.get(
    '/public/invoices/:id',
    handler((req, res) => {
      const invoice = store.getInvoiceById(req.params.id);
      if (!invoice) throw new HttpError(404, 'Invoice not found.');
      if (!store.isModuleEnabled(invoice.companyId, 'invoices')) throw new HttpError(404, 'Invoice not found.');
      const companyRecord = store.getCompanyById(invoice.companyId);
      const templates = store.listInvoiceTemplates(invoice.companyId);
      // Prefer the snapshot frozen at issue time so the public copy never drifts
      // from what the customer was originally sent.
      const template =
        invoice.templateSnapshot ||
        (invoice.templateId ? store.getInvoiceTemplateById(invoice.templateId) : undefined) ||
        templates.find((t) => t.isDefault) ||
        templates[0] ||
        undefined;
      const client =
        (invoice.clientId ? store.getClientById(invoice.clientId) : undefined) ||
        (invoice.contactId ? store.getClientById(invoice.contactId) : undefined);
      // The review mark is ours, not the client's.
      const { reviewFlag: _flag, reviewNote: _note, ...sent } = invoice;
      res.json({
        invoice: sent,
        template,
        company: companyRecord
          ? { id: companyRecord.id, name: companyRecord.name, address: companyRecord.address, logoUrl: companyRecord.logoUrl }
          : undefined,
        client: client
          ? { id: client.id, name: client.name, nameAr: client.nameAr, nameEn: client.nameEn, address: client.address, email: client.email }
          : undefined,
      });
    }),
  );

  // Public quotation (no auth), for the QR on a printed quotation. Only what
  // the client was sent: no opportunity, no internal ids beyond the record.
  /** The influencer's number, where the signing code goes. */
  const signingPhone = (agreement: { contactId: string; companyId: string }) => {
    const phone = store.getContactById(agreement.contactId)?.phone?.trim();
    if (!phone || phone.replace(/\D/g, '').length < 7) return '';
    return store.getWhatsappInstanceForCompany(agreement.companyId) ? phone : '';
  };
  /** Enough of a number to recognise it, not to read it: +968 •••• 1234. */
  const maskPhone = (phone?: string) => {
    const digits = (phone ?? '').replace(/\D/g, '');
    return digits ? `+${digits.slice(0, 3)} •••• ${digits.slice(-4)}` : null;
  };

  // An influencer agreement by its share link: read it, accept it with a name, or decline.
  const publicAgreement = (id: string) => {
    const agreement = store.agreements.get(id);
    if (!agreement) throw new HttpError(404, 'Agreement not found.');
    const templates = store.listInvoiceTemplates(agreement.companyId, 'invoice');
    const brand = templates.find((t) => t.isDefault) || templates[0];
    const company = store.getCompanyById(agreement.companyId);
    const view = agreementView(store, agreement);
    const sig = agreement.signature;
    return {
      id: view.id, status: view.status, sentAt: view.sentAt, acceptedAt: view.acceptedAt, acceptedName: view.acceptedName,
      declinedAt: view.declinedAt,
      // Signing asks for a code on WhatsApp when there is a number to send it to.
      needsCode: Boolean(signingPhone(agreement)),
      codeTo: maskPhone(signingPhone(agreement)),
      signature: sig ? {
        image: sig.image ?? null, verified: sig.verified, phone: maskPhone(sig.phone), ip: sig.ip ?? null,
        userAgent: sig.userAgent ?? null, hash: sig.hash, at: sig.at,
      } : null,
      companyName: view.companyName, influencerName: view.influencerName, handles: view.handles,
      campaignName: view.campaignName, clientName: view.clientName, startDate: view.startDate, endDate: view.endDate,
      items: view.items, fee: view.fee, currency: view.currency, terms: view.terms, termsEn: view.termsEn,
      brand: {
        logoUrl: brand?.logoUrl || company?.logoUrl || null,
        letterheadImageUrl: brand?.letterheadImageUrl || null,
        signatureUrl: brand?.signatureUrl || null,
        stampUrl: brand?.stampUrl || null,
        accentColor: brand?.accentColor || null,
      },
    };
  };

  app.get('/public/agreements/:id', handler((req, res) => { res.json(publicAgreement(req.params.id)); }));

  // ── Signing: a code on the influencer's WhatsApp, a drawn signature, and the proof kept with it.
  const OTP_MINUTES = 10;
  const OTP_TRIES = 5;
  const otpHashOf = (id: string, code: string) => createHash('sha256').update(`${id}:${code}`).digest('hex');
  const clientIp = (req: express.Request) => String(req.ip || req.socket.remoteAddress || '').slice(0, 80) || undefined;

  app.post(
    '/public/agreements/:id/code',
    handler(async (req, res) => {
      const agreement = store.agreements.get(req.params.id);
      if (!agreement) throw new HttpError(404, 'Agreement not found.');
      if (agreement.status !== 'sent') throw new HttpError(409, 'This agreement is not open for a reply.');
      const phone = signingPhone(agreement);
      if (!phone) throw new HttpError(409, 'There is no number to send a code to.');
      const last = store.agreements.otp(agreement.id).sentAt;
      if (last && Date.now() - new Date(last).getTime() < 60_000) throw new HttpError(429, 'Wait a minute before asking for a new code.');
      const code = String(randomInt(100000, 1000000));
      const view = agreementView(store, agreement);
      const text = `رمز التوقيع على اتفاقية حملة "${view.campaignName}": ${code}\nصالح لمدة ${OTP_MINUTES} دقائق. لا تشاركه مع أحد.\n\nSigning code for the "${view.campaignName}" agreement: ${code} (valid ${OTP_MINUTES} minutes; do not share it).`;
      try {
        await sendWhatsappText(store, agreement.companyId, phone, text);
      } catch (error) {
        logger.warn({ err: error, agreementId: agreement.id }, 'agreement code not sent');
        throw new HttpError(503, 'We could not send the code on WhatsApp. Please contact the agency.');
      }
      // Only its hash is kept: the code itself is nowhere in the database.
      store.agreements.setOtp(agreement.id, otpHashOf(agreement.id, code), new Date(Date.now() + OTP_MINUTES * 60_000).toISOString());
      res.json({ sentTo: maskPhone(phone), minutes: OTP_MINUTES });
    }),
  );

  app.post(
    '/public/agreements/:id/accept',
    handler((req, res) => {
      const agreement = store.agreements.get(req.params.id);
      if (!agreement) throw new HttpError(404, 'Agreement not found.');
      if (agreement.status !== 'sent') throw new HttpError(409, 'This agreement is not open for a reply.');
      const body = asRecord(req.body, 'body');
      const name = requiredString(body.name, 'name', { min: 2 });
      const image = optionalString(body.signature);
      if (!image || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)) throw new HttpError(400, 'Draw your signature first.');
      if (image.length > 400_000) throw new HttpError(400, 'The signature is too large.');
      const phone = signingPhone(agreement);
      if (phone) {
        const otp = store.agreements.otp(agreement.id);
        const code = String(body.code ?? '').replace(/\D/g, '');
        if (!otp.hash || !otp.expiresAt) throw new HttpError(400, 'Ask for a code first.');
        if (otp.tries >= OTP_TRIES) throw new HttpError(429, 'Too many wrong codes. Ask for a new one.');
        if (new Date(otp.expiresAt).getTime() < Date.now()) throw new HttpError(400, 'The code has expired. Ask for a new one.');
        if (otpHashOf(agreement.id, code) !== otp.hash) {
          store.agreements.wrongOtp(agreement.id);
          throw new HttpError(400, 'The code is not right.');
        }
      }
      const view = setAgreementStatus(store, agreement.id, 'accepted', {
        name: name.slice(0, 200),
        signature: {
          image, phone: phone || undefined, verified: Boolean(phone),
          ip: clientIp(req), userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300) || undefined,
        },
      });
      store.createActivityEvent({
        companyId: agreement.companyId,
        actorName: name.slice(0, 200),
        entityType: 'campaign',
        entityId: agreement.campaignId,
        action: 'agreement_signed',
        summary: `${view.influencerName} signed the agreement${phone ? ' (WhatsApp code confirmed)' : ''}.`,
        metadata: { agreementId: agreement.id },
      });
      // Their copy, signed, on WhatsApp. Best effort: the signature stands either way.
      if (phone) {
        const lang = String(body.language ?? 'ar').startsWith('en') ? 'en' : 'ar';
        void (async () => {
          const file = await agreementPdf(view, lang);
          await sendWhatsappMedia(store, agreement.companyId, phone, {
            data: file.pdf, fileName: file.fileName, mimeType: 'application/pdf',
            caption: lang === 'ar' ? `نسختك الموقّعة من اتفاقية "${view.campaignName}". شكراً لك.` : `Your signed copy of the "${view.campaignName}" agreement. Thank you.`,
          });
        })().catch((error) => logger.warn({ err: error, agreementId: agreement.id }, 'signed agreement copy not sent'));
      }
      res.json(publicAgreement(agreement.id));
    }),
  );

  app.post(
    '/public/agreements/:id/decline',
    handler((req, res) => {
      const agreement = store.agreements.get(req.params.id);
      if (!agreement) throw new HttpError(404, 'Agreement not found.');
      if (agreement.status !== 'sent') throw new HttpError(409, 'This agreement is not open for a reply.');
      const reason = optionalString(asRecord(req.body ?? {}, 'body').reason);
      setAgreementStatus(store, agreement.id, 'declined', { reason: reason?.slice(0, 2000) });
      res.json(publicAgreement(agreement.id));
    }),
  );

  app.get(
    '/public/quotations/:id',
    handler((req, res) => {
      const quote = store.getQuotationById(req.params.id);
      if (!quote || !store.isModuleEnabled(quote.companyId, 'sales')) throw new HttpError(404, 'Quotation not found.');
      const quoteTemplates = store.listInvoiceTemplates(quote.companyId, 'quote');
      const invoiceTemplates = store.listInvoiceTemplates(quote.companyId, 'invoice');
      // Without a quotation template of its own, a quote wears the company's
      // invoice branding laid out as a quotation (its hand-built invoice canvas
      // would print "Invoice", so only the settings carry over).
      const brand = invoiceTemplates.find((t) => t.isDefault) || invoiceTemplates[0];
      const template =
        (quote.templateId ? store.getInvoiceTemplateById(quote.templateId) : undefined)
        || quoteTemplates.find((t) => t.isDefault) || quoteTemplates[0]
        || (brand ? { ...brand, docType: 'quote' as const, doc: undefined } : undefined);
      const companyRecord = store.getCompanyById(quote.companyId);
      const client = store.getClientById(quote.clientId);
      // Quote data for the document (spec 2026-11-19 §4.3 names). The opportunity stays out on purpose.
      const contact = quote.contactId ? store.getContactById(quote.contactId) : undefined;
      const owner = quote.ownerUserId ? store.getUserById(quote.ownerUserId) : undefined;
      // The salesperson's job title in this company: the employee record, else the position.
      const ownerTitle = owner
        ? store.listEmployees(quote.companyId).find((e) => e.userId === owner.id && e.jobTitle?.trim())?.jobTitle?.trim()
          || (() => {
            const positionId = owner.companyRoles?.find((r) => r.companyId === quote.companyId)?.positionId || owner.positionId;
            return positionId ? store.getPositionById(positionId)?.title : undefined;
          })()
        : undefined;
      const extrasRaw: Record<string, { type: 'text' | 'date'; value: string | undefined }> = {
        'fields.validUntil': { type: 'date', value: new Date(quote.validUntil).toISOString() },
        'contact.name': { type: 'text', value: contact?.contactPerson || client?.contactName },
        'contact.phone': { type: 'text', value: contact?.phone },
        'owner.name': { type: 'text', value: owner?.name },
        'owner.email': { type: 'text', value: owner?.email },
        'owner.title': { type: 'text', value: ownerTitle },
        'to.phone': { type: 'text', value: client?.phone || contact?.phone },
        'to.taxId': { type: 'text', value: client?.vatNumber || contact?.taxNumber },
      };
      const extras = Object.fromEntries(Object.entries(extrasRaw).filter(([, v]) => v.value));
      res.json({
        quotation: {
          id: quote.id,
          quoteNumber: quote.quoteNumber,
          issueDate: quote.issueDate,
          validUntil: quote.validUntil,
          status: quote.status,
          items: quote.items.map((item) => ({
            sku: item.sku, description: item.description, descriptionAr: item.descriptionAr, descriptionEn: item.descriptionEn,
            quantity: item.quantity, unitPrice: item.unitPrice,
            discount: item.discount, discountType: item.discountType, lineTotal: item.lineTotal,
            lineType: item.lineType, optional: item.optional, details: item.details, unit: item.unit,
          })),
          subtotal: quote.subtotal,
          taxRate: quote.taxRate,
          taxAmount: quote.taxAmount,
          totalAmount: quote.totalAmount,
          currency: quote.currency,
          notes: quote.notes,
          language: quote.language ?? null,
          extras,
          content: store.getDocumentContent('quote', quote.id),
        },
        template,
        company: companyRecord
          ? { id: companyRecord.id, name: companyRecord.name, address: companyRecord.address, logoUrl: companyRecord.logoUrl }
          : undefined,
        client: client ? { id: client.id, name: client.name, nameAr: client.nameAr, nameEn: client.nameEn, address: client.address, email: client.email } : undefined,
      });
    }),
  );

  // A printed QR carries only a record id. This finds which kind of document
  // it is, so a scan always opens the right page (and an old QR that points at
  // /invoice/:id still lands on a letter or quotation). Kind and id only.
  app.get(
    '/public/resolve/:id',
    handler((req, res) => {
      const id = req.params.id;
      const candidates: Array<{ kind: string; module: string; load: () => { companyId: string } | undefined }> = [
        { kind: 'invoice', module: 'invoices', load: () => store.getInvoiceById(id) },
        { kind: 'quotation', module: 'sales', load: () => store.getQuotationById(id) },
        { kind: 'delivery', module: 'sales', load: () => store.getDeliveryById(id) },
        { kind: 'document', module: 'documents', load: () => { const d = store.getDocumentById(id); return d && library.publicMayOpen(d, undefined) ? d : undefined; } },
      ];
      for (const candidate of candidates) {
        const record = candidate.load();
        if (record && store.isModuleEnabled(record.companyId, candidate.module)) {
          res.json({ kind: candidate.kind, id });
          return;
        }
      }
      throw new HttpError(404, 'Document not found.');
    }),
  );

  // Public delivery-note payload (no auth), mirroring the public invoice route.
  app.get(
    '/public/deliveries/:id',
    handler((req, res) => {
      const delivery = store.getDeliveryById(req.params.id);
      if (!delivery) throw new HttpError(404, 'Delivery not found.');
      if (!store.isModuleEnabled(delivery.companyId, 'sales')) throw new HttpError(404, 'Delivery not found.');
      const order = delivery.salesOrderId ? store.getSalesOrderById(delivery.salesOrderId) : undefined;
      const companyRecord = store.getCompanyById(delivery.companyId);
      const deliveryTemplates = store.listInvoiceTemplates(delivery.companyId, 'delivery');
      const template =
        delivery.templateSnapshot
        || (delivery.templateId ? store.getInvoiceTemplateById(delivery.templateId) : undefined)
        || deliveryTemplates.find((t) => t.isDefault)
        || deliveryTemplates[0]
        || undefined;
      const client = order?.clientId ? store.getClientById(order.clientId) : undefined;
      res.json({
        delivery,
        salesOrder: order,
        template,
        company: companyRecord,
        client: client
          ? {
              id: client.id,
              name: client.name,
              address: client.address,
              email: client.email,
              phone: (client as any).phone,
              vatNumber: (client as any).vatNumber,
            }
          : undefined,
      });
    }),
  );

  app.get(
    '/deliveries/:id/pdf',
    authMiddleware,
    handler(async (req, res) => {
      const delivery = store.getDeliveryById(req.params.id);
      if (!delivery) throw new HttpError(404, 'Delivery not found.');
      requireCompanyAccess(req, delivery.companyId);
      const templates = store.listInvoiceTemplates(delivery.companyId, 'delivery');
      const tpl =
        delivery.templateSnapshot
        || (delivery.templateId ? store.getInvoiceTemplateById(delivery.templateId) : undefined)
        || templates.find((t) => t.isDefault)
        || templates[0];
      const docPage = (tpl as any)?.doc?.page as { size?: string; orientation?: string } | undefined;
      const format: 'A4' | 'Letter' = docPage?.size === 'Letter' ? 'Letter' : 'A4';
      const landscape = docPage?.orientation === 'landscape';
      const appUrl = (process.env.APP_PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
      const lang = typeof req.query.lang === 'string' && /^[a-z-]{2,8}$/i.test(req.query.lang) ? req.query.lang : '';
      const url = `${appUrl}/delivery/${delivery.id}${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`;
      let pdf: Buffer;
      try {
        pdf = await renderInvoicePdf({ url, format, landscape });
      } catch (err) {
        throw new HttpError(503, 'PDF rendering is unavailable. Ensure APP_PUBLIC_URL points to the running app and Chromium is installed.');
      }
      const safe = delivery.deliveryNumber.replace(/[^a-zA-Z0-9._-]+/g, '-');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="DeliveryNote-${safe}.pdf"`);
      res.end(pdf);
    }),
  );

  app.get(
    '/invoices/:id/pdf',
    authMiddleware,
    handler(async (req, res) => {
      const invoice = store.getInvoiceById(req.params.id);
      if (!invoice) throw new HttpError(404, 'Invoice not found.');
      requireCompanyAccess(req, invoice.companyId);
      // Same page a customer would see; the caller's language sets direction (pdf/document-pdf.ts).
      let file: { pdf: Buffer; fileName: string };
      try {
        file = await invoicePdf(invoice, req.query.lang);
      } catch (error) {
        if (error instanceof PdfUnavailableError) throw new HttpError(503, error.message);
        throw error;
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
      res.setHeader('Content-Length', file.pdf.length);
      res.end(file.pdf);
    }),
  );

  /**
   * A vendor bill is an internal document — unlike a customer invoice it is
   * never meant to be shared by link, so the print view is not public. The PDF
   * route mints a short-lived single-use ticket and hands it to the headless
   * browser, which is the only reader that needs unauthenticated access.
   */
  const billPrintTickets = new Map<string, { billId: string; forPayee: boolean; expiresAt: number }>();
  const issueBillPrintTicket = (billId: string, forPayee: boolean): string => {
    const now = Date.now();
    for (const [key, value] of billPrintTickets) {
      if (value.expiresAt <= now) billPrintTickets.delete(key);
    }
    const ticket = randomUUID();
    billPrintTickets.set(ticket, { billId, forPayee, expiresAt: now + 60_000 });
    return ticket;
  };
  const redeemBillPrintTicket = (ticket: string, billId: string): { forPayee: boolean } | null => {
    const found = billPrintTickets.get(ticket);
    if (!found) return null;
    // Single use: a ticket that has been spent cannot be replayed.
    billPrintTickets.delete(ticket);
    return found.billId === billId && found.expiresAt > Date.now() ? { forPayee: found.forPayee } : null;
  };
  routeContext.billPdf = (bill, lang, { forPayee }) => vendorBillPdf(bill, issueBillPrintTicket(bill.id, forPayee), lang);

  /**
   * The copy that leaves the company: our notes and review marks stay with us,
   * and the body says what the work was instead.
   */
  const payeeCopy = (bill: VendorBill): VendorBill => {
    const work = bill.source && bill.source.type !== 'manual' ? [bill.source.label, bill.source.context].filter(Boolean).join(' · ') : '';
    return { ...bill, notes: work || undefined, reviewFlag: undefined, reviewNote: undefined };
  };

  const buildBillDocument = (bill: VendorBill) => {
    const companyRecord = store.getCompanyById(bill.companyId);
    const supplier = bill.supplierId ? store.getContactById(bill.supplierId) : undefined;
    const order = bill.purchaseOrderId ? store.getPurchaseOrderById(bill.purchaseOrderId) : undefined;
    const payments = store.listVendorBillPayments(bill.id);
    const currency = store.getCompanyFinanceSettings(bill.companyId)?.currencyCode || 'USD';
    // Explicit choice first, then the company's default bill template, then any
    // bill template at all. A company that never set one still gets a document.
    const billTemplates = store.listInvoiceTemplates(bill.companyId, 'bill');
    const template =
      (bill.templateId ? store.getInvoiceTemplateById(bill.templateId) : undefined) ||
      billTemplates.find((t) => t.isDefault) ||
      billTemplates[0] ||
      undefined;
    return {
      bill,
      currency,
      template,
      templates: billTemplates.map((t) => ({ id: t.id, name: t.name, isDefault: Boolean(t.isDefault) })),
      company: companyRecord
        ? {
            id: companyRecord.id,
            name: companyRecord.name,
            address: companyRecord.address,
            logoUrl: companyRecord.logoUrl,
            taxId: (companyRecord as any).taxId,
          }
        : undefined,
      vendor: supplier
        ? { id: supplier.id, name: supplier.name, address: supplier.address, email: supplier.email, phone: supplier.phone }
        : { name: bill.vendorName },
      // The ordered lines are the closest thing a bill has to a body, but they
      // only belong on the document when the bill covers the whole order. On a
      // partial bill they would show line totals that contradict the total,
      // which is worse than no breakdown at all.
      lines:
        order && Math.abs(Number(order.totalAmount || 0) - bill.amount) < 0.01
          ? order.items?.map((item: any) => ({
              description: String(item.description || ''),
              quantity: Number(item.quantity || 0),
              unitCost: Number(item.unitCost || 0),
              lineTotal: Number(item.quantity || 0) * Number(item.unitCost || 0),
            })) ?? []
          : [],
      orderNumber: order?.orderNumber,
      payments,
    };
  };

  app.get(
    '/vendor-bills/:id/document',
    authMiddleware,
    handler((req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      res.json(buildBillDocument(bill));
    }),
  );

  // Read by the headless browser only, and only with a live ticket.
  app.get(
    '/public/vendor-bills/:id',
    handler((req, res) => {
      const ticket = typeof req.query.t === 'string' ? req.query.t : '';
      const redeemed = ticket ? redeemBillPrintTicket(ticket, req.params.id) : null;
      if (!redeemed) {
        throw new HttpError(403, 'This print link has expired.');
      }
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      if (!store.isModuleEnabled(bill.companyId, 'vendor-bills')) throw new HttpError(404, 'Vendor bill not found.');
      const document = buildBillDocument(redeemed.forPayee ? payeeCopy(bill) : bill);
      res.json(redeemed.forPayee ? { ...document, payments: [] } : document);
    }),
  );

  app.patch(
    '/vendor-bills/:id/template',
    authMiddleware,
    handler((req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const templateId = body.templateId === null ? null : optionalString(body.templateId) ?? null;
      try {
        res.json(withActor(req, () => store.setVendorBillTemplate(req.params.id, templateId)));
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not set the template.');
      }
    }),
  );

  app.get(
    '/vendor-bills/:id/pdf',
    authMiddleware,
    handler(async (req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      let file: { pdf: Buffer; fileName: string };
      try {
        file = await routeContext.billPdf!(bill, req.query.lang, { forPayee: req.query.copy === 'payee' });
      } catch (error) {
        if (error instanceof PdfUnavailableError) throw new HttpError(503, error.message);
        throw error;
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
      res.setHeader('Content-Length', file.pdf.length);
      res.end(file.pdf);
    }),
  );

  app.post(
    '/auth/login',
    loginRateLimiter,
    handler((req, res) => {
      const body = asRecord(req.body, 'body');
      const email = requiredString(body.email, 'email', { min: 3 });
      const password = requiredString(body.password, 'password', { min: 1 });
      const user = store.findUserByEmail(email);
      if (!user || !verifyPassword(password, user.password)) {
        throw new HttpError(401, 'Invalid credentials.');
      }
      // Transparently upgrade legacy plaintext passwords to a hash on login.
      if (!isHashed(user.password)) {
        try {
          store.updateUser(user.id, { password });
        } catch {
          /* non-fatal: login still succeeds */
        }
      }
      const token = store.issueToken(user.id);
      res.json({ token, user: store.actingUser(store.sanitizeUser(user)) });
    }),
  );

  app.post('/auth/logout', (req, res) => {
    const header = req.headers.authorization;
    if (header) {
      const token = header.replace('Bearer ', '').trim();
      store.revokeToken(token);
    }
    res.json({ success: true });
  });

  app.get(
    '/auth/me',
    authMiddleware,
    handler((req, res) => {
      res.json({ user: req.user });
    }),
  );

  app.put(
    '/auth/me',
    authMiddleware,
    handler((req, res) => {
      const body = asRecord(req.body, 'body');
      const user = store.updateUser(req.user!.id, {
        name: body.name !== undefined ? requiredString(body.name, 'name', { min: 2 }) : undefined,
        avatar: body.avatar !== undefined ? uploadedImage(body.avatar, 'avatar') : undefined,
      });
      if (!user) throw new HttpError(404, 'User not found.');
      res.json({ user: store.actingUser(user) });
    }),
  );

  registerTaskPartRoutes(app, routeContext);
  registerTaskChecklistRoutes(app, routeContext);
  registerProjectPlanRoutes(app, routeContext);
  registerPasswordRoutes(app, routeContext, { sendLink: sendPasswordLink, limiter: loginRateLimiter });
  registerNotificationRoutes(app, routeContext);
  registerLiveRoutes(app, routeContext, liveHub);
  app.use(createTeamChatRouter(routeContext, { live: liveHub, push }));

  registerAdminRoutes(app, routeContext, { followTreeMove: (req, ids) => followTreeMove(req, ids), topOf: (id) => topOf(store.companyTreeNodes(), id) });

  registerHoldingRoutes(app, routeContext, { followTreeMove: (req, ids) => followTreeMove(req, ids) });
  // A wrapper: updateUserFromRequest is declared further down and only called per request.
  registerGroupPeopleRoutes(app, routeContext, { updateUser: (req, userId, body) => updateUserFromRequest(req, userId, body) });
  registerAuthzRoutes(app, routeContext, {
    // The same locks requireAcademyUnlocked applies, so the UI need not guess.
    academyLocked: (user, companyId) => (!academyEnforce || user.isSuperAdmin || store.isTrainingCompany(companyId)
      ? []
      : academyLockedModules(store, user)),
  });

  registerStandardRoleRoutes(app, routeContext);

  registerCustomFieldRoutes(app, routeContext);

  // ─── Document builder ───────────────────────────────────────────────────────
  const DOCUMENT_TYPES = ['letter', 'memo', 'quote', 'certificate', 'statement', 'custom'] as const;
  const DOCUMENT_SOURCES = ['none', 'client', 'invoice', 'contact', 'delivery_note', 'opportunity', 'sales_order'] as const;
  const parseManualFields = (value: unknown) => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) throw new HttpError(400, 'manualFields must be an array.');
    return value.map((raw) => {
      const f = asRecord(raw, 'field');
      return { key: requiredString(f.key, 'key', { min: 1 }), label: requiredString(f.label, 'label', { min: 1 }) };
    });
  };
  const loadDocTemplate = (req: AuthedRequest) => {
    const t = store.getDocumentTemplateById(req.params.id);
    if (!t) throw new HttpError(404, 'Document template not found.');
    requireCompanyRoles(req, t.companyId, companyManagementRoles);
    return t;
  };
  app.get('/companies/:companyId/document-templates', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.listDocumentTemplates(req.params.companyId));
  }));
  app.post('/companies/:companyId/document-templates', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    try {
      const t = withActor(req, () => store.createDocumentTemplate(req.params.companyId, {
        name: requiredString(body.name, 'name', { min: 1 }),
        type: (body.type !== undefined ? enumValue(body.type, 'type', DOCUMENT_TYPES as any) : 'letter') as any,
        dataSource: (body.dataSource !== undefined ? enumValue(body.dataSource, 'dataSource', DOCUMENT_SOURCES as any) : 'none') as any,
        letterhead: body.letterhead,
        doc: body.doc,
        manualFields: parseManualFields(body.manualFields),
      }));
      res.status(201).json(t);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not create template.');
    }
  }));
  app.get('/document-templates/:id', authMiddleware, handler((req, res) => { res.json(loadDocTemplate(req)); }));
  app.put('/document-templates/:id', authMiddleware, handler((req, res) => {
    loadDocTemplate(req);
    const body = asRecord(req.body, 'body');
    try {
      res.json(store.updateDocumentTemplate(req.params.id, {
        name: body.name !== undefined ? requiredString(body.name, 'name', { min: 1 }) : undefined,
        type: body.type !== undefined ? (enumValue(body.type, 'type', DOCUMENT_TYPES as any) as any) : undefined,
        dataSource: body.dataSource !== undefined ? (enumValue(body.dataSource, 'dataSource', DOCUMENT_SOURCES as any) as any) : undefined,
        letterhead: body.letterhead,
        doc: body.doc,
        manualFields: parseManualFields(body.manualFields),
      }));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not update template.');
    }
  }));
  app.delete('/document-templates/:id', authMiddleware, handler((req, res) => {
    loadDocTemplate(req);
    try { store.deleteDocumentTemplate(req.params.id); res.status(204).end(); }
    catch (error) { throw new HttpError(400, error instanceof Error ? error.message : 'Could not delete template.'); }
  }));

  const DOCUMENT_KEYS = { view: 'documents.view', edit: 'documents.edit', manage: 'documents.delete' } as const;
  const loadDocument = (req: AuthedRequest, need: keyof typeof DOCUMENT_KEYS = 'view', action = 'open') => {
    const d = store.getDocumentById(req.params.id);
    if (!d) throw new HttpError(404, 'Document not found.');
    if (!library.open(req, documentRef(d), need, action)) requireCompanyRoles(req, d.companyId, companyManagementRoles, DOCUMENT_KEYS[need]);
    return d;
  };
  // A document prints what it links to, so the record must be the company's own.
  const ensureDocumentRecordInCompany = (recordType: string | undefined, recordId: string | undefined, companyId: string) => {
    if (!recordId || !recordType || recordType === 'none') return;
    const owner = (() => {
      switch (recordType) {
        case 'client': return store.getClientById(recordId)?.companyId;
        case 'contact': return store.getContactById(recordId)?.companyId;
        case 'invoice': return store.getInvoiceById(recordId)?.companyId;
        case 'delivery_note': return store.getDeliveryById(recordId)?.companyId;
        case 'opportunity': return store.getOpportunityById(recordId)?.companyId;
        case 'sales_order': return store.getSalesOrderById(recordId)?.companyId;
        default: return undefined;
      }
    })();
    // Clients and contacts: the company's book (the group's, when it shares the group's work).
    const inBook = (recordType === 'client' || recordType === 'contact') && owner !== undefined && store.sameContactBook(owner, companyId);
    if (owner !== companyId && !inBook) throw new HttpError(400, 'The linked record does not belong to this company.');
  };

  // A document's fill-in values: a flat map of short strings, nothing else.
  const parseFieldValues = (value: unknown): Record<string, string> | undefined => {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'fieldValues must be an object of text values.');
    const out: Record<string, string> = {};
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      if (!/^[\w.]{1,80}$/.test(key)) throw new HttpError(400, `Field name ${key.slice(0, 40)} is invalid.`);
      if (raw === null || raw === undefined) continue;
      if (typeof raw !== 'string' && typeof raw !== 'number') throw new HttpError(400, `Field ${key} must be text.`);
      const text = String(raw);
      if (key === 'document.body') {
        // The text written on the page like in Word: the editor's JSON, never HTML.
        if (text.length > 400000) throw new HttpError(400, 'The document text is too long.');
        let parsed: unknown;
        try { parsed = JSON.parse(text); } catch { throw new HttpError(400, 'The document text could not be read.'); }
        if (!parsed || typeof parsed !== 'object' || (parsed as { type?: unknown }).type !== 'doc' || !Array.isArray((parsed as { content?: unknown }).content)) {
          throw new HttpError(400, 'The document text could not be read.');
        }
        out[key] = text;
        continue;
      }
      if (text.length > 20000) throw new HttpError(400, `Field ${key} is too long.`);
      out[key] = text;
    }
    return out;
  };

  app.get('/companies/:companyId/documents', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.listDocuments(req.params.companyId).filter((d) => !library.hidden(req, documentRef(d))));
  }));
  app.post('/companies/:companyId/documents', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    ensureDocumentRecordInCompany(optionalString(body.recordType), optionalString(body.recordId), req.params.companyId);
    try {
      const d = withActor(req, () => store.createDocument(req.params.companyId, {
        templateId: requiredString(body.templateId, 'templateId'),
        title: optionalString(body.title),
        recordType: body.recordType !== undefined ? (enumValue(body.recordType, 'recordType', DOCUMENT_SOURCES as any) as any) : undefined,
        recordId: optionalString(body.recordId),
        fieldValues: parseFieldValues(body.fieldValues),
        status: body.status !== undefined
          ? (enumValue(body.status, 'status', ['draft', 'final']) as any)
          : undefined,
      }));
      void documentText.enqueue('document', d.id);
      res.status(201).json(d);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not create document.');
    }
  }));
  app.get('/documents/:id', authMiddleware, handler((req, res) => { res.json(loadDocument(req)); }));
  app.put('/documents/:id', authMiddleware, handler((req, res) => {
    const existing = loadDocument(req, 'edit', 'edit');
    const body = asRecord(req.body, 'body');
    // A finalized document is what was issued: its wording never changes.
    const editsContent = body.title !== undefined || body.fieldValues !== undefined || body.recordId !== undefined || body.recordType !== undefined;
    if (existing.status === 'final' && (editsContent || body.status === 'draft')) {
      throw new HttpError(409, 'This document is final and can no longer be changed. Create a new one instead.');
    }
    if (body.recordId !== undefined || body.recordType !== undefined) {
      // Check the pair as it will be stored, so changing only one half cannot
      // point an old id at a new kind of record.
      const nextId = body.recordId !== undefined ? optionalString(body.recordId) : existing.recordId;
      const nextType = optionalString(body.recordType) ?? existing.recordType;
      if (nextId && (!nextType || nextType === 'none')) throw new HttpError(400, 'Say what kind of record the document links to.');
      ensureDocumentRecordInCompany(nextType, nextId, existing.companyId);
    }
    const saved = store.updateDocument(req.params.id, {
      title: optionalString(body.title),
      fieldValues: parseFieldValues(body.fieldValues),
      recordType: body.recordType !== undefined && body.recordType !== null
        ? (enumValue(body.recordType, 'recordType', DOCUMENT_SOURCES as any) as any)
        : undefined,
      recordId: body.recordId !== undefined ? (optionalString(body.recordId) ?? '') : undefined,
      status: body.status !== undefined ? (enumValue(body.status, 'status', ['draft', 'final']) as any) : undefined,
    });
    void documentText.enqueue('document', req.params.id);
    res.json(saved);
  }));
  app.delete('/documents/:id', authMiddleware, handler((req, res) => {
    loadDocument(req, 'manage', 'delete');
    store.deleteDocument(req.params.id);
    documentText.remove('document', req.params.id);
    res.status(204).end();
  }));
  // The text of a generated document, fields filled in (what the assistant reads).
  app.get('/documents/:id/text', authMiddleware, handler((req, res) => {
    const doc = loadDocument(req, 'view', 'read');
    const known = documentText.get('document', doc.id);
    // Read again when the document changed after its text was last read.
    const stored = known && new Date(known.extractedAt) >= new Date(doc.updatedAt) ? known : documentText.indexDocument(doc.id);
    res.json(textPage(doc.id, doc.title, stored, req.query));
  }));

  // Resolve a document's merge context (company + bound record + manual fields)
  // into a flat token map the print page substitutes into the design.
  const resolveDocumentContext = (doc: ReturnType<typeof store.getDocumentById>): Record<string, string> => {
    const ctx: Record<string, string> = {};
    if (!doc) return ctx;
    const company: any = store.getCompanyById(doc.companyId);
    if (company) {
      ctx['company.name'] = company.name || '';
      ctx['company.address'] = company.address || '';
      ctx['company.email'] = company.email || '';
      ctx['company.phone'] = company.phone || '';
      ctx['company.vatNumber'] = company.vatNumber || company.taxNumber || '';
    }
    ctx['today'] = new Date().toLocaleDateString('en-GB');
    ctx['document.date'] = new Date(doc.createdAt).toLocaleDateString('en-GB');
    ctx['document.number'] = doc.title;
    const rid = doc.recordId;
    if (rid && doc.recordType === 'client') {
      const c: any = store.getClientById(rid);
      if (c) Object.assign(ctx, { 'client.name': c.name || '', 'client.email': c.email || '', 'client.phone': c.phone || '', 'client.address': c.address || '', 'client.vatNumber': c.vatNumber || '' });
    } else if (rid && doc.recordType === 'invoice') {
      const i: any = store.getInvoiceById(rid);
      if (i) Object.assign(ctx, {
        'invoice.number': i.invoiceNumber || '', 'invoice.total': String(i.total ?? ''),
        'invoice.outstanding': String(i.outstandingAmount ?? i.total ?? ''),
        'invoice.issueDate': i.issueDate ? new Date(i.issueDate).toLocaleDateString('en-GB') : '',
        'invoice.dueDate': i.dueDate ? new Date(i.dueDate).toLocaleDateString('en-GB') : '',
        'invoice.status': i.status || '',
      });
    } else if (rid && doc.recordType === 'contact') {
      const c: any = store.getContactById(rid);
      if (c) Object.assign(ctx, { 'contact.name': c.name || '', 'contact.email': c.email || '', 'contact.phone': c.phone || '', 'contact.company': c.company || '', 'contact.role': c.role || '' });
    }
    // Manual field values entered on the document take precedence.
    Object.assign(ctx, doc.fieldValues || {});
    return ctx;
  };

  // Public, unauthenticated print view (opaque UUID — not enumerable). Puppeteer
  // renders this to PDF; the browser QR/print flows use it too.
  app.get('/public/documents/:id', handler((req, res) => {
    const doc = store.getDocumentById(req.params.id);
    if (!doc) throw new HttpError(404, 'Document not found.');
    if (!store.isModuleEnabled(doc.companyId, 'documents')) throw new HttpError(404, 'Document not found.');
    // A private document has no public page; the people who may open it come with a short-lived key.
    if (!library.publicMayOpen(doc, req.query.token)) throw new HttpError(404, 'Document not found.');
    const company = store.getCompanyById(doc.companyId);
    const client = doc.recordType === 'client' && doc.recordId
      ? store.getClientById(doc.recordId)
      : undefined;
    res.json({
      title: doc.title,
      doc: doc.docSnapshot ?? null,
      letterhead: doc.letterheadSnapshot ?? null,
      template: doc.templateSnapshot ?? null,
      invoice: doc.templateSnapshot
        ? {
            id: doc.id,
            invoiceNumber: doc.title,
            companyId: doc.companyId,
            clientId: client?.id ?? '',
            issueDate: doc.createdAt,
            dueDate: doc.createdAt,
            lineItems: [],
            total: 0,
            status: doc.status === 'final' ? 'Sent' : 'Draft',
            notes: doc.fieldValues['document.notes'] ?? '',
            currency: '',
            taxRate: 0,
          }
        : null,
      // Printable identity only: never a contact's notes, tags, owner or pipeline.
      company: company
        ? {
            id: company.id, name: company.name, legalName: company.legalName, address: company.address, city: company.city,
            country: company.country, logoUrl: company.logoUrl, phone: company.phone, email: company.email, website: company.website,
            taxNumber: company.taxNumber, registrationNumber: company.registrationNumber, taxDetails: company.taxDetails,
          }
        : null,
      client: client ? { id: client.id, name: client.name, address: client.address, email: client.email } : null,
      fields: doc.fieldValues,
      context: resolveDocumentContext(doc),
    });
  }));

  // Opening a private document in the browser: the key its page needs (null when it has an ordinary page).
  app.get('/documents/:id/view-key', authMiddleware, handler((req, res) => {
    const doc = loadDocument(req);
    res.json({ key: store.library.isPrivate(documentRef(doc)) ? library.viewKey(doc.id) : null });
  }));

  app.get('/documents/:id/pdf', authMiddleware, handler(async (req, res) => {
    const doc = loadDocument(req, 'view', 'download');
    const appUrl = (process.env.APP_PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
    const typedPage = doc.templateSnapshot?.doc && typeof doc.templateSnapshot.doc === 'object'
      ? (doc.templateSnapshot.doc as any).page
      : undefined;
    const format: 'A4' | 'Letter' =
      typedPage?.size === 'Letter' || (doc.letterheadSnapshot as any)?.pageSize === 'Letter'
        ? 'Letter'
        : 'A4';
    const landscape = typedPage?.orientation === 'landscape';
    const key = store.library.isPrivate(documentRef(doc)) ? `?token=${library.viewKey(doc.id)}` : '';
    const url = `${appUrl}/document/${doc.id}${key}`;
    let pdf: Buffer;
    try {
      pdf = await renderInvoicePdf({ url, format, landscape });
    } catch (err) {
      throw new HttpError(503, 'PDF rendering is unavailable. Ensure APP_PUBLIC_URL points to the running app and Chromium is installed.');
    }
    const safe = doc.title.replace(/[^a-zA-Z0-9._-]+/g, '-') || 'document';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}.pdf"`);
    res.end(pdf);
  }));

  /** A new template's fields from a parsed payload, for its company. */
  const templateInput = (companyId: string, payload: ReturnType<typeof parseInvoiceTemplatePayload>) => ({
    companyId,
    name: payload.name!,
    docType: payload.docType ?? 'invoice',
    layout: payload.layout!,
    isDefault: payload.isDefault ?? false,
    followsIdentity: payload.followsIdentity ?? false,
    primaryColor: payload.primaryColor!,
    accentColor: payload.accentColor!,
    logoUrl: payload.logoUrl,
    headerImageUrl: payload.headerImageUrl,
    footerImageUrl: payload.footerImageUrl,
    letterheadPdfUrl: payload.letterheadPdfUrl,
    letterheadImageUrl: payload.letterheadImageUrl,
    stampUrl: payload.stampUrl,
    signatureUrl: payload.signatureUrl,
    signatureLabel: payload.signatureLabel,
    columns: payload.columns,
    bankAccounts: payload.bankAccounts,
    qrEnabled: payload.qrEnabled ?? true,
    qrPosition: payload.qrPosition ?? 'center',
    sectionBreaks: payload.sectionBreaks,
    doc: payload.doc,
    paymentInstructions: payload.paymentInstructions,
    terms: payload.terms,
    footerNote: payload.footerNote,
    watermarkEnabled: payload.watermarkEnabled ?? false,
    watermarkText: payload.watermarkText,
    watermarkOpacity: payload.watermarkOpacity,
    showCompanyAddress: payload.showCompanyAddress ?? true,
    showTaxId: payload.showTaxId ?? true,
  });

  app.get(
    '/companies/:companyId/invoice-templates',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const docType = (
        typeof req.query.docType === 'string' && templateDocTypes.includes(req.query.docType as TemplateDocType)
          ? req.query.docType
          : 'invoice'
      ) as TemplateDocType;
      res.json(store.listInvoiceTemplates(req.params.companyId, docType));
    }),
  );

  app.post(
    '/companies/:companyId/invoice-templates',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const payload = parseInvoiceTemplatePayload(req.body);
      try {
        res.status(201).json(
          store.createInvoiceTemplate(templateInput(req.params.companyId, payload)),
        );
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not create invoice template.');
      }
    }),
  );

  app.put(
    '/invoice-templates/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInvoiceTemplateById(req.params.id);
      if (!existing) throw new HttpError(404, 'Invoice template not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const payload = parseInvoiceTemplatePayload(req.body, { partial: true });
      try {
        const updated = store.updateInvoiceTemplate(req.params.id, payload);
        if (!updated) throw new HttpError(404, 'Invoice template not found.');
        res.json(updated);
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not update invoice template.');
      }
    }),
  );

  app.delete(
    '/invoice-templates/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInvoiceTemplateById(req.params.id);
      if (!existing) throw new HttpError(404, 'Invoice template not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      try {
        store.deleteInvoiceTemplate(req.params.id);
        res.json({ success: true });
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not delete invoice template.');
      }
    }),
  );

  // ─── Group template library (one workplace, phase 2) ─────────────────────
  // A template's company is its issuing company. The library is the group's
  // shared companies, read once; each company answers with its own rights.
  // A group with no register (umbrella) holds only work templates, managed
  // with documents.* there (its invoices.* writes are refused).
  const TEMPLATE_USE_KEY: Record<TemplateDocType, string> = {
    invoice: 'invoices.create', quote: 'sales.create', bill: 'vendor-bills.create', delivery: 'logistics.create',
    letter: 'documents.create', memo: 'documents.create', certificate: 'documents.create', statement: 'documents.create', custom: 'documents.create',
  };
  const templateKeys = (companyId: string) => (store.isUmbrellaCompany(companyId)
    ? { view: 'documents.view', edit: 'documents.edit' }
    : { view: 'invoices.view', edit: 'invoices.edit' });
  const reaches = (req: AuthedRequest, companyId: string) =>
    Boolean(req.user?.isSuperAdmin) || accessibleCompanyIds(req.user!).includes(companyId);
  const docTypeOf = (value: unknown): TemplateDocType => (
    typeof value === 'string' && templateDocTypes.includes(value as TemplateDocType) ? value as TemplateDocType : 'invoice'
  );

  app.get('/companies/:companyId/template-library', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyAccess(req, companyId);
    const docType = docTypeOf(req.query.docType);
    const legal = isLegalTemplateType(docType);
    const templates: Array<Record<string, unknown>> = [];
    const companies: Array<{ id: string; name: string; isGroup: boolean; canEdit: boolean }> = [];
    const missing: string[] = [];
    for (const id of store.templateLibraryCompanyIds(companyId)) {
      const company = store.getCompanyById(id);
      if (!company) continue;
      const isGroup = Boolean(company.isUmbrella);
      const keys = templateKeys(id);
      if (!reaches(req, id) || !allowsKey(req, id, keys.view, companyManagementRoles)) {
        missing.push(company.name);
        continue;
      }
      const canEdit = allowsKey(req, id, keys.edit, companyManagementRoles);
      // A legal kind is never issued by a group with no register.
      companies.push({ id, name: company.name, isGroup, canEdit: canEdit && !(isGroup && legal) });
      const canUse = !(isGroup && legal) && allowsKey(req, id, TEMPLATE_USE_KEY[docType], companyManagementRoles);
      for (const t of store.listInvoiceTemplates(id, docType)) {
        templates.push({
          ...t,
          issuingCompanyId: isGroup ? null : id,
          issuingCompanyName: isGroup ? null : company.name,
          canEdit, canUse,
        });
      }
    }
    res.json({ templates, companies, missing });
  }));

  // ─── What a company puts on its papers (finance/company-identity.ts) ─────
  // Read and changed by whoever reads and changes the company's templates.
  const identityView = (req: AuthedRequest, companyId: string) => {
    const keys = templateKeys(companyId);
    if (!reaches(req, companyId)) throw forbidden(companyId, keys.view);
    requirePermission(req, companyId, keys.view, companyManagementRoles);
    const { templates, suggested } = store.templatesAndIdentity(companyId);
    const identity = store.identity.get(companyId) ?? null;
    return { identity, suggested: identity ? null : suggested, templates, canEdit: allowsKey(req, companyId, keys.edit, companyManagementRoles) };
  };

  app.get('/companies/:companyId/document-identity', authMiddleware, handler((req, res) => {
    if (!store.getCompanyById(req.params.companyId)) throw new HttpError(404, 'Company not found.');
    requireCompanyAccess(req, req.params.companyId);
    res.json(identityView(req, req.params.companyId));
  }));

  /** Saves the identity and, when a list is sent, which of the company's templates follow it. */
  app.put('/companies/:companyId/document-identity', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    if (!store.getCompanyById(companyId)) throw new HttpError(404, 'Company not found.');
    requireCompanyAccess(req, companyId);
    const { edit } = templateKeys(companyId);
    if (!reaches(req, companyId)) throw forbidden(companyId, edit);
    requirePermission(req, companyId, edit, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    const identity = parseIdentity(body.identity);
    const { follows } = body;
    if (follows !== undefined && (!Array.isArray(follows) || follows.some((id) => typeof id !== 'string'))) throw new HttpError(400, 'follows must be a list of template ids.');
    const own = store.templatesAndIdentity(companyId).templates;
    if (Array.isArray(follows) && follows.some((id) => !own.some((t) => t.id === id))) throw new HttpError(400, 'A template in follows is not one of this company’s.');
    withActor(req, () => store.saveCompanyIdentity(companyId, identity, follows as string[] | undefined, req.user!.id));
    res.json(identityView(req, companyId));
  }));

  /** A group template (no issuing company): only in a group with no register, only a work kind. */
  const loadWorkTemplate = (req: AuthedRequest) => {
    const existing = store.getInvoiceTemplateById(req.params.id);
    if (!existing) throw new HttpError(404, 'Template not found.');
    requireCompanyRoles(req, existing.companyId, companyManagementRoles);
    if (!store.isUmbrellaCompany(existing.companyId)) {
      throw new HttpError(400, 'This template belongs to a company: change it from that company’s templates.');
    }
    return existing;
  };
  const refuseLegalKind = (docType: TemplateDocType | undefined) => {
    if (docType && isLegalTemplateType(docType)) {
      throw new HttpError(400, 'This kind of document needs a company that issues it: choose one of the group’s companies.');
    }
  };

  app.post('/companies/:companyId/work-templates', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    requireCompanyRoles(req, companyId, companyManagementRoles);
    if (!store.isUmbrellaCompany(companyId)) {
      throw new HttpError(400, 'A company keeps its templates under its own templates.');
    }
    const payload = parseInvoiceTemplatePayload(req.body);
    refuseLegalKind(payload.docType ?? 'invoice');
    try {
      res.status(201).json(withActor(req, () => store.createInvoiceTemplate(templateInput(companyId, payload))));
    } catch (error: any) {
      throw new HttpError(400, error?.message || 'Could not create the template.');
    }
  }));

  app.put('/work-templates/:id', authMiddleware, handler((req, res) => {
    loadWorkTemplate(req);
    const payload = parseInvoiceTemplatePayload(req.body, { partial: true });
    refuseLegalKind(payload.docType);
    try {
      res.json(store.updateInvoiceTemplate(req.params.id, payload));
    } catch (error: any) {
      throw new HttpError(400, error?.message || 'Could not update the template.');
    }
  }));

  app.delete('/work-templates/:id', authMiddleware, handler((req, res) => {
    loadWorkTemplate(req);
    if (store.invoiceTemplateInUse(req.params.id)) {
      throw new HttpError(400, 'Documents were made from this template, so it stays.');
    }
    store.deleteInvoiceTemplate(req.params.id);
    res.json({ success: true });
  }));

  /** Another issuing company in the same library, while nothing was made from the template. */
  app.put('/invoice-templates/:id/issuer', authMiddleware, handler((req, res) => {
    const existing = store.getInvoiceTemplateById(req.params.id);
    if (!existing) throw new HttpError(404, 'Template not found.');
    const target = requiredString(asRecord(req.body, 'body').companyId, 'companyId');
    requireCompanyAccess(req, existing.companyId);
    if (!reaches(req, existing.companyId)) throw forbidden(existing.companyId, templateKeys(existing.companyId).edit);
    requirePermission(req, existing.companyId, templateKeys(existing.companyId).edit, companyManagementRoles);
    if (!store.getCompanyById(target)) throw new HttpError(404, 'Company not found.');
    if (!store.templateLibraryCompanyIds(existing.companyId).includes(target)) {
      throw new HttpError(400, 'That company is not in this template’s group.');
    }
    if (!reaches(req, target)) throw forbidden(target, templateKeys(target).edit);
    requirePermission(req, target, templateKeys(target).edit, companyManagementRoles);
    res.json(withActor(req, () => store.moveInvoiceTemplate(existing.id, target)));
  }));

  app.get(
    '/positions',
    authMiddleware,
    handler((req, res) => {
      requireAdmin(req);
      res.json(store.listPositions());
    }),
  );

  app.get(
    '/positions/:id',
    authMiddleware,
    handler((req, res) => {
      requireAdmin(req);
      const position = store.getPositionById(req.params.id);
      if (!position) throw new HttpError(404, 'Position not found.');
      res.json(position);
    }),
  );

  app.post(
    '/positions',
    authMiddleware,
    handler((req, res) => {
      // Positions are shared by every company, so only the super admin changes them.
      requireSuperAdmin(req);
      const body = asRecord(req.body, 'body');
      const position = store.createPosition({
        title: requiredString(body.title, 'title', { min: 2 }),
        companyId: optionalString(body.companyId),
      });
      res.status(201).json(position);
    }),
  );

  app.put(
    '/positions/:id',
    authMiddleware,
    handler((req, res) => {
      // Positions are shared by every company, so only the super admin changes them.
      requireSuperAdmin(req);
      if (!store.getPositionById(req.params.id)) throw new HttpError(404, 'Position not found.');
      const body = asRecord(req.body, 'body');
      res.json(store.updatePosition(req.params.id, requiredString(body.title, 'title', { min: 2 })));
    }),
  );

  app.delete(
    '/positions/:id',
    authMiddleware,
    handler((req, res) => {
      // Positions are shared by every company, so only the super admin changes them.
      requireSuperAdmin(req);
      store.deletePosition(req.params.id);
      res.json({ success: true });
    }),
  );

  app.get(
    '/users',
    authMiddleware,
    handler((req, res) => {
      if (req.user!.isSuperAdmin) {
        res.json(store.listUsers());
        return;
      }
      const visible = userAdminCompanyIds(req);
      if (!visible.size) throw new HttpError(403, 'Admin access required.');
      res.json(
        store
          .listUsers()
          .map((user) => scopeUserToCompanies(user, visible))
          .filter((user): user is NonNullable<typeof user> => Boolean(user)),
      );
    }),
  );

  app.get(
    '/users/:id',
    authMiddleware,
    handler((req, res) => {
      const user = store.getUserById(req.params.id);
      if (req.user!.isSuperAdmin || req.user!.id === req.params.id) {
        if (!user) throw new HttpError(404, 'User not found.');
        res.json(user);
        return;
      }
      const scoped = user ? scopeUserToCompanies(user, userAdminCompanyIds(req)) : undefined;
      if (!scoped) throw new HttpError(403, 'You do not have permission to view this user.');
      res.json(scoped);
    }),
  );

  app.get(
    '/companies/:companyId/users',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager']);
      res.json(store.getUsersByCompany(req.params.companyId));
    }),
  );

  // Minimal member directory (id/names/avatar only) readable by ANY company
  // member — used to populate assignee pickers without exposing the full,
  // sensitive user records (emails, roles, cost/commission rates).
  app.get(
    '/companies/:companyId/members',
    authMiddleware,
    handler((req, res) => {
      requireCompanyAccess(req, req.params.companyId);
      res.json(
        store.getUsersByCompany(req.params.companyId).map((u) => ({
          id: u.id,
          name: u.name,
          nameAr: u.nameAr,
          nameEn: u.nameEn,
          avatar: u.avatar ?? null,
        })),
      );
    }),
  );

  // Task assignee picker: the company's people, then its group's (each with its company's name).
  app.get(
    '/companies/:companyId/assignable',
    authMiddleware,
    handler((req, res) => {
      requireCompanyAccess(req, req.params.companyId);
      const card = (u: SanitizedUser) => ({ id: u.id, name: u.name, nameAr: u.nameAr, nameEn: u.nameEn, avatar: u.avatar ?? null });
      const own = store.getUsersByCompany(req.params.companyId).map(card);
      const sisters = new Set(store.sisterCompanyIds(req.params.companyId));
      const group = store.groupPeople(req.params.companyId).map((u) => {
        const home = (u.companyIds ?? []).find((id) => sisters.has(id));
        return { ...card(u), companyName: home ? store.getCompanyById(home)?.name ?? '' : '' };
      });
      res.json([...own, ...group]);
    }),
  );

  app.post(
    '/users',
    authMiddleware,
    handler(async (req, res) => {
      const payload = parseUserPayload(req.body);
      // Seeds and tools may still pass a password; people added in the app get an invitation instead.
      const suppliedPassword = asRecord(req.body, 'body').password !== undefined;
      assertNoForeignPractice(null, [...(payload.companyIds ?? []), ...payload.companyRoles!.map((a) => a.companyId)]);
      assertUserManagementPermission(req, payload.companyRoles!);
      assertRolesWithin(req, payload.companyRoles!);
      assertRolesAvailable(payload.companyRoles!);
      // Only the person who controls the platform may grant the super-admin flag.
      const isSuperAdmin = payload.isSuperAdmin === true;
      if (isSuperAdmin) requirePlatformControl(req);
      const user = withActor(req, () => store.createUser({
        id: userIdFromBody(asRecord(req.body, 'body').id),
        name: payload.name!,
        nameAr: payload.nameAr,
        nameEn: payload.nameEn,
        email: payload.email!,
        password: suppliedPassword ? payload.password! : unusablePassword(),
        companyIds: payload.companyIds!,
        companyRoles: payload.companyRoles!,
        role: payload.role || payload.companyRoles![0].role,
        positionId: payload.positionId,
        avatar: payload.avatar,
        isSuperAdmin,
        commissionEligible: payload.commissionEligible,
        defaultCommissionRate: payload.defaultCommissionRate,
        defaultCommissionBasis: payload.defaultCommissionBasis,
        costRatePerHour: payload.costRatePerHour,
      }));
      // The new person sets their own password from an emailed link; when the
      // email cannot go out, the link comes back for the admin to pass on.
      const invite = suppliedPassword
        ? { sent: false }
        : await sendPasswordLink(user.id, 'invite').catch((error) => {
          logger.error('Failed to send the invitation', error);
          return { sent: false };
        });
      res.status(201).json({ user, invite });
    }),
  );

  /**
   * PUT /users/:id, as a function: the one place a person's details and
   * company access change, with every guard. The group's people screen
   * (companies/people-routes.ts) changes access through it too.
   */
  const updateUserFromRequest = async (req: AuthedRequest, targetId: string, rawBody: unknown) => {
      const existing = store.getUserById(targetId);
    if (!existing) throw new HttpError(404, 'User not found.');
    const payload = parseUserPayload(rawBody, { partial: true });
    requireNamesLeft(payload, existing);
    const existingAssignments =
      existing.companyRoles
      || existing.companyIds.map((companyId) => ({
        companyId,
        role: existing.role,
        positionId: existing.positionId,
      }));
    requireNotOwner(req, existing);
    if (!req.user!.isSuperAdmin) {
      // A company admin edits only people already in a company they manage,
      // and never the platform's super admin. Sign-in details (name, email,
      // password) are shared by every company the person works in, so they
      // change only when the admin manages all of them.
      const manages = (companyId: string) => allowsRule(req, companyId, 'USERS_WRITE');
      const isSelf = req.user!.id === existing.id;
      if (existing.isSuperAdmin && !isSelf) throw new HttpError(403, 'Only the super admin can change this user.', { code: 'SUPER_ADMIN_ONLY' });
      if (!isSelf && !existingAssignments.some((a) => manages(a.companyId))) {
        throw new HttpError(403, 'You can only edit people in companies you administer or manage.', { code: 'USER_OUTSIDE_COMPANY' });
      }
      const identityChange =
        (payload.name !== undefined && payload.name !== existing.name)
        || (payload.nameAr !== undefined && payload.nameAr !== (existing.nameAr ?? ''))
        || (payload.nameEn !== undefined && payload.nameEn !== (existing.nameEn ?? ''))
        || (payload.email !== undefined && payload.email.toLowerCase() !== existing.email.toLowerCase())
        || payload.password !== undefined;
      if (identityChange && !isSelf && !existingAssignments.every((a) => manages(a.companyId))) {
        throw new HttpError(403, 'This person also works in other companies, so only the super admin can change their name, email or password.', { code: 'IDENTITY_SHARED' });
      }
      // Sign-in details open everything the person holds now, so each role they
      // hold must be one the editor may manage, whatever else this request changes
      // (the checks below look only at the assignments that change). v2 also: no
      // higher than me, as for a password reset.
      if (identityChange && !isSelf) {
        assertUserManagementPermission(req, existingAssignments);
        requireTargetWithin(req, existing.id, existingAssignments.map((a) => a.companyId));
      }
    }
    let targetAssignments =
      payload.companyRoles
      || existingAssignments;
    if (!req.user!.isSuperAdmin && payload.companyRoles) {
      // A company admin sends only the companies they can see. Assignments in
      // other companies are kept exactly as they are, and touching one is refused.
      const manageable = (companyId: string) => allowsRule(req, companyId, 'USERS_WRITE');
      const existingByCompany = new Map(existingAssignments.map((a) => [a.companyId, a]));
      const foreignChange = payload.companyRoles.find((a) => {
        if (manageable(a.companyId)) return false;
        const before = existingByCompany.get(a.companyId);
        return !before || before.role !== a.role || (before.positionId ?? undefined) !== (a.positionId ?? undefined);
      });
      if (foreignChange) {
        throw new HttpError(403, 'You can only change user assignments in companies you administer or manage.', { code: 'USER_OUTSIDE_COMPANY' });
      }
      targetAssignments = [
        ...payload.companyRoles.filter((a) => manageable(a.companyId)),
        ...existingAssignments.filter((a) => !manageable(a.companyId)),
      ];
    }
    assertNoForeignPractice(existing.id, [...targetAssignments.map((a) => a.companyId), ...(payload.companyIds ?? [])]);
    if (req.user!.isSuperAdmin) {
      // Super-admins have role 'Employee' but full user-management power via
      // the isSuperAdmin flag, so route them through the simple check (which
      // early-returns) instead of the per-company branch below.
      assertUserManagementPermission(req, targetAssignments);
    } else {
      const existingByCompany = new Map(
        existingAssignments.map((assignment) => [assignment.companyId, assignment]),
      );
      const targetByCompany = new Map(
        targetAssignments.map((assignment) => [assignment.companyId, assignment]),
      );
      const canManageAssignment = (companyId: string) =>
        allowsRule(req, companyId, 'USERS_WRITE');
      const changedAssignments = targetAssignments.filter((assignment) => {
        const existingAssignment = existingByCompany.get(assignment.companyId);
        return (
          canManageAssignment(assignment.companyId) &&
          (
            !existingAssignment ||
            existingAssignment.role !== assignment.role ||
            (existingAssignment.positionId ?? undefined) !== (assignment.positionId ?? undefined)
          )
        );
      });
      const unmanagedTargetChange = targetAssignments.find((assignment) => {
        if (canManageAssignment(assignment.companyId)) return false;
        const existingAssignment = existingByCompany.get(assignment.companyId);
        return (
          !existingAssignment ||
          existingAssignment.role !== assignment.role ||
          (existingAssignment.positionId ?? undefined) !== (assignment.positionId ?? undefined)
        );
      });
      const unmanagedRemoval = existingAssignments.find(
        (assignment) =>
          !canManageAssignment(assignment.companyId) &&
          !targetByCompany.has(assignment.companyId),
      );
      if (unmanagedTargetChange || unmanagedRemoval) {
        throw new HttpError(403, 'You can only change user assignments in companies you administer or manage.', { code: 'USER_OUTSIDE_COMPANY' });
      }
      const managedRemovals = existingAssignments.filter(
        (assignment) => canManageAssignment(assignment.companyId) && !targetByCompany.has(assignment.companyId),
      );
      const assignmentsToAuthorize =
        changedAssignments.length > 0
          ? changedAssignments
          // Only removals: what needs authorising is ending those, in companies the caller manages.
          : managedRemovals.length > 0
            ? managedRemovals
            : targetAssignments.filter((assignment) => canManageAssignment(assignment.companyId));
      if (!assignmentsToAuthorize.length) {
        throw new HttpError(403, 'You can only manage users in companies you administer or manage.', { code: 'USER_OUTSIDE_COMPANY' });
      }
      // Changing or ending someone's role is also a decision about the role
      // they hold now: a Manager can't demote or remove an Admin (all engines;
      // v2 also checks requireTargetWithin). Removals alongside changes count too.
      const previousRoles = [...changedAssignments, ...managedRemovals]
        .map((a) => existingByCompany.get(a.companyId))
        .filter((a): a is CompanyRoleAssignment => Boolean(a));
      assertUserManagementPermission(req, [...assignmentsToAuthorize, ...managedRemovals, ...previousRoles]);
    }
    // Who is a super admin is decided by one person (the platform owner). A form
    // sending the flag back unchanged is not a change.
    const superChange = payload.isSuperAdmin !== undefined && payload.isSuperAdmin !== Boolean(existing.isSuperAdmin);
    if (superChange && req.user!.isSuperAdmin) {
      requirePlatformControl(req);
      // Nobody left to run the platform.
      if (!payload.isSuperAdmin && req.user!.id === existing.id) {
        throw new HttpError(400, 'You can\'t take this from yourself.', { code: 'OWN_SUPER_ADMIN' });
      }
    }
    const safePayload = superChange && req.user!.isSuperAdmin ? payload : { ...payload, isSuperAdmin: undefined };
    // Only a new or changed role must still be available; an unchanged one
    // stays, so a user can be edited after their role's group was deleted.
    const existingRoleByCompany = new Map(
      existingAssignments.map((assignment) => [assignment.companyId, assignment.role]),
    );
    assertRolesAvailable(
      targetAssignments.filter(
        (assignment) => existingRoleByCompany.get(assignment.companyId) !== assignment.role,
      ),
    );
    const roleChanges = targetAssignments.filter(
      (assignment) => existingRoleByCompany.get(assignment.companyId) !== assignment.role,
    );
    assertRolesWithin(req, roleChanges);
    // C-1: companies whose role for this person changes or goes.
    // The membership kept is what write() stores in companyIds (the super
    // admin may send companyIds alone): a company dropped there counts too (N-7).
    const keptCompanyIds = new Set(req.user!.isSuperAdmin && payload.companyIds
      ? payload.companyIds
      : targetAssignments.map((a) => a.companyId));
    const touched = [...new Set([
      ...roleChanges.map((a) => a.companyId).filter((id) => existingRoleByCompany.has(id)),
      ...existingAssignments.filter((a) => !targetAssignments.some((t) => t.companyId === a.companyId)).map((a) => a.companyId),
      ...[...new Set([...existing.companyIds, ...existingAssignments.map((a) => a.companyId)])].filter((id) => !keptCompanyIds.has(id)),
    ])];
    requireTargetWithin(req, existing.id, touched);
    const write = () => store.updateUser(targetId, {
      ...safePayload,
      companyIds: req.user!.isSuperAdmin && payload.companyIds
        ? payload.companyIds
        : targetAssignments.map((assignment) => assignment.companyId),
      companyRoles: targetAssignments,
      role: payload.role || targetAssignments[0]?.role || existing.role,
    });
    // v2: a role given here is the person's main role in that company (a
    // custom main role is replaced; add-ons stay), and companyRoles, written
    // above, matches it. Legacy and shadow keep the legacy sync's answer.
    const updated = withActor(req, () => userGuards.guarded(touched, () => (engine === 'v2'
      ? store.transaction(() => {
        const prior = new Map(roleChanges.map((a) => [a.companyId, store.authz.assignments(existing.id, a.companyId)]));
        const out = write();
        if (!out) return out;
        for (const assignment of roleChanges) {
          const main = store.authz.systemRole(assignment.companyId, String(assignment.role).toLowerCase());
          if (!main) continue;
          const addOnRoleIds = (prior.get(assignment.companyId) ?? [])
            .filter((r) => !r.isMain && !r.viaHoldingGroupId && !r.endsAt && r.roleId !== main.id && !store.authz.getRole(r.roleId)?.isSystem)
            .map((r) => r.roleId);
          store.authz.setAssignments(existing.id, assignment.companyId, { mainRoleId: main.id, addOnRoleIds }, req.user!.id);
        }
        return store.getUserById(existing.id) ?? out;
      })
      : write())));
    if (!updated) throw new HttpError(404, 'User not found.');
    // A new password ends the person's other sign-ins (an admin's change ends all of them).
    if (payload.password !== undefined) {
      const here = req.user!.id === updated.id ? (req.headers.authorization ?? '').replace('Bearer ', '').trim() : undefined;
      store.revokeUserTokens(updated.id, here);
    }
    return updated;
  };

  app.put(
    '/users/:id',
    authMiddleware,
    handler(async (req, res) => {
      res.json(await updateUserFromRequest(req, req.params.id, keepGroupCompanies(req.params.id, req.body)));
    }),
  );

  /**
   * A person on a group scope works in every company of the group: the edit
   * window may change their role in one, but leaving one out does not remove
   * it. Ending the scope (Work scope) is how someone leaves the group.
   */
  const keepGroupCompanies = (userId: string, body: unknown) => {
    const person = store.getUserById(userId);
    const scope = person?.workScope;
    const payload = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    if (!person || scope?.kind !== 'group' || !payload || !Array.isArray(payload.companyRoles)) return body;
    const tree = new Set(store.sharedTreeIds(scope.groupId));
    const sent = new Set(payload.companyRoles.map((r) => (r && typeof r === 'object' ? (r as { companyId?: unknown }).companyId : undefined)));
    const current = person.companyRoles?.length
      ? person.companyRoles
      : person.companyIds.map((companyId) => ({ companyId, role: person.role, positionId: person.positionId }));
    const kept = current.filter((r) => tree.has(r.companyId) && !sent.has(r.companyId));
    if (!kept.length) return body;
    const companyIds = Array.isArray(payload.companyIds) ? [...new Set([...payload.companyIds, ...kept.map((r) => r.companyId)])] : payload.companyIds;
    return { ...payload, companyRoles: [...payload.companyRoles, ...kept], ...(companyIds !== undefined ? { companyIds } : {}) };
  };

  /**
   * Brings a person's memberships in line with a group scope: the role in
   * every company of the group they lack, and what the scope gave before
   * removed where the company left. Their own roles stay as they are.
   */
  const applyWorkScope = async (req: AuthedRequest, userId: string, scope: WorkScope | null, opts: { followingMove?: boolean } = {}) => {
    const person = store.getUserById(userId);
    if (!person) throw new HttpError(404, 'User not found.');
    const before = person.workScope ?? null;
    const current = person.companyRoles?.length
      ? person.companyRoles
      : person.companyIds.map((companyId) => ({ companyId, role: person.role, positionId: person.positionId }));
    const sameGroup = before?.kind === 'group' && scope?.kind === 'group' && before.groupId === scope.groupId;
    let roles = current;
    if (before?.kind === 'group' && !sameGroup) {
      // Ending a group scope takes back only what it gave and nobody changed since.
      const keep = scope?.kind === 'company' ? scope.companyId : null;
      const gave = scopeGiven(current, before);
      roles = current.filter((r) => !gave.has(r.companyId) || r.companyId === keep);
    }
    let saved: WorkScope | null = scope;
    if (scope?.kind === 'group') {
      const plan = planGroupScope(roles, {
        role: scope.role,
        prevRole: sameGroup ? before.role : undefined,
        given: sameGroup ? before.given : [],
        // A move keeps removals; set again by the super admin: the whole group, removals included.
        left: sameGroup && opts.followingMove ? before.left : [],
        restore: !opts.followingMove,
      }, store.sharedTreeIds(scope.groupId));
      roles = plan.next;
      saved = { kind: 'group', groupId: scope.groupId, role: scope.role, given: plan.given, left: plan.left };
    }
    const changed = roles.length !== current.length
      || roles.some((r, i) => r.companyId !== current[i]?.companyId || r.role !== current[i]?.role);
    if (changed) await updateUserFromRequest(req, userId, { companyRoles: roles });
    store.setUserWorkScope(userId, saved);
    return store.getUserById(userId)!;
  };

  /** Where a person works: one company, a whole group, or as before (null). Super admin only. */
  app.put(
    '/users/:id/work-scope',
    authMiddleware,
    handler(async (req, res) => {
      requireSuperAdmin(req);
      const person = store.getUserById(req.params.id);
      if (!person) throw new HttpError(404, 'User not found.');
      requireNotOwner(req, person);
      const raw = asRecord(req.body, 'body').scope;
      let scope: WorkScope | null = null;
      if (raw !== null && raw !== undefined) {
        const body = asRecord(raw, 'scope');
        if (body.kind === 'company') {
          const companyId = requiredString(body.companyId, 'scope.companyId');
          if (!person.companyIds.includes(companyId)) throw new HttpError(400, 'Add the person to this company first.');
          scope = { kind: 'company', companyId };
        } else if (body.kind === 'group') {
          const groupId = requiredString(body.groupId, 'scope.groupId');
          const group = store.getCompanyById(groupId);
          if (!group || group.parentCompanyId || subtreeIds(store.companyTreeNodes(), groupId).length < 2) {
            throw new HttpError(400, 'Choose a group: a top company with companies under it.');
          }
          const role = enumValue(body.role, 'scope.role', SCOPE_ROLES);
          scope = { kind: 'group', groupId, role, given: [] };
        } else {
          throw new HttpError(400, 'scope.kind must be company or group.');
        }
      }
      res.json(await applyWorkScope(req, person.id, scope));
    }),
  );

  /**
   * After a company moves in the tree: people on a group scope follow it. One
   * person who can't follow (e.g. they are a company's last Admin) doesn't stop
   * the others; the move stands and they are named in the answer.
   */
  const followTreeMove = async (req: AuthedRequest, groupIds: string[]) => {
    const notFollowed: Array<{ userId: string; message: string }> = [];
    for (const groupId of new Set(groupIds)) {
      for (const userId of store.usersWithGroupScope(groupId)) {
        try {
          await applyWorkScope(req, userId, store.getUserById(userId)?.workScope ?? null, { followingMove: true });
        } catch (error) {
          notFollowed.push({ userId, message: error instanceof Error ? error.message : String(error) });
        }
      }
    }
    return notFollowed;
  };

  app.delete(
    '/users/:id',
    authMiddleware,
    handler(async (req, res) => {
      const existing = store.getUserById(req.params.id);
      if (!existing) throw new HttpError(404, 'User not found.');
      const targetAssignments =
        existing.companyRoles
        || existing.companyIds.map((companyId) => ({
          companyId,
          role: existing.role,
          positionId: existing.positionId,
        }));
      if (existing.isPlatformOwner) throw new HttpError(403, 'The platform owner\'s account can\'t be deleted.', { code: 'PLATFORM_OWNER' });
      if (existing.isSuperAdmin && !req.user!.isSuperAdmin) throw new HttpError(403, 'Only the super admin can delete this user.', { code: 'SUPER_ADMIN_ONLY' });
      // Deleting a super admin takes the flag away, so it is the platform owner's to do.
      if (existing.isSuperAdmin) requirePlatformControl(req);
      assertUserManagementPermission(req, targetAssignments);
      const companyIds = targetAssignments.map((a) => a.companyId);
      requireTargetWithin(req, existing.id, companyIds);
      // Errors go to the global handler: a data rule is a 400 there, a fault a 500 (N-4).
      withActor(req, () => userGuards.guarded(companyIds, () => store.deleteUser(req.params.id)));
      res.json({ success: true });
    }),
  );

  app.get(
    '/projects',
    authMiddleware,
    handler((req, res) => {
      // Every company the person belongs to, each by its own visibility (in SQL).
      const viewer = viewerOf(req);
      const parts = accessibleCompanyIds(req.user!)
        .filter((companyId) => store.isModuleEnabled(companyId, 'projects'))
        .map((companyId) => ({ companyId, viewer }));
      res.json(store.listVisibleProjects(parts));
    }),
  );

  app.get(
    '/projects/:id',
    authMiddleware,
    handler((req, res) => {
      const project = store.getProjectById(req.params.id);
      if (!project) throw new HttpError(404, 'Project not found.');
      requireProjectViewAccess(req, project);
      res.json(project);
    }),
  );

  app.post(
    '/projects',
    authMiddleware,
    handler((req, res) => {
      const payload: ReturnType<typeof parseProjectPayload> & { forCompanyId?: string } = parseProjectPayload(req.body);
      placeWork(req, payload, true);
      requireCompanyRoles(req, payload.companyId!, ['Admin', 'Manager']);
      ensureWorkMembers(payload.memberIds || [], payload.companyId!, 'memberIds');
      ensureWorkClient(payload.clientId, payload.companyId!);
      const project = withActor(req, () =>
        store.createProject({
          name: payload.name!,
          nameAr: payload.nameAr,
          nameEn: payload.nameEn,
          description: payload.description || '',
          color: payload.color || '',
          companyId: payload.companyId!,
          forCompanyId: payload.forCompanyId,
          visibility: payload.visibility!,
          memberIds: payload.memberIds || [],
          clientId: payload.clientId,
          status: payload.status,
          priority: payload.priority,
          startDate: payload.startDate ?? undefined,
          endDate: payload.endDate ?? undefined,
          budget: payload.budget ?? undefined,
        }),
      );
      res.status(201).json(project);
    }),
  );

  app.put(
    '/projects/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getProjectById(req.params.id);
      if (!existing) throw new HttpError(404, 'Project not found.');
      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
      const payload = parseProjectPayload(req.body, { partial: true });
      requireNamesLeft(payload, existing);
      if (payload.companyId && payload.companyId !== existing.companyId) {
        requireCompanyRoles(req, payload.companyId, ['Admin', 'Manager']);
      }
      const targetCompanyId = payload.companyId || existing.companyId;
      const targetMemberIds = payload.memberIds ?? existing.memberIds ?? [];
      const targetClientId = payload.clientId !== undefined ? payload.clientId : existing.clientId;
      ensureWorkMembers(targetMemberIds, targetCompanyId, 'memberIds');
      ensureWorkClient(targetClientId, targetCompanyId);
      const effStart = payload.startDate === null ? null : payload.startDate ?? existing.startDate;
      const effEnd = payload.endDate === null ? null : payload.endDate ?? existing.endDate;
      if (effStart && effEnd && Date.parse(effStart) > Date.parse(effEnd)) {
        throw new HttpError(400, 'The project must start on or before its end date.');
      }
      const project = withActor(req, () => store.updateProject(req.params.id, payload));
      if (!project) throw new HttpError(404, 'Project not found.');
      res.json(project);
    }),
  );

  app.delete(
    '/projects/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getProjectById(req.params.id);
      if (!existing) throw new HttpError(404, 'Project not found.');
      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
      store.deleteProject(req.params.id);
      res.json({ success: true });
    }),
  );

  app.post(
    '/projects/:id/members',
    authMiddleware,
    handler((req, res) => {
      const project = store.getProjectById(req.params.id);
      if (!project) throw new HttpError(404, 'Project not found.');
      requireCompanyRoles(req, project.companyId, ['Admin', 'Manager']);
      const body = asRecord(req.body, 'body');
      const userId = requiredString(body.userId, 'userId');
      ensureWorkMembers([userId], project.companyId, 'userId');
      const updated = withActor(req, () => store.addProjectMember(req.params.id, userId));
      if (!updated) throw new HttpError(404, 'Project not found.');
      res.json(updated);
    }),
  );

  app.delete(
    '/projects/:id/members/:userId',
    authMiddleware,
    handler((req, res) => {
      const project = store.getProjectById(req.params.id);
      if (!project) throw new HttpError(404, 'Project not found.');
      requireCompanyRoles(req, project.companyId, ['Admin', 'Manager']);
      ensureWorkMembers([req.params.userId], project.companyId, 'userId');
      const updated = withActor(req, () => store.removeProjectMember(req.params.id, req.params.userId));
      if (!updated) throw new HttpError(404, 'Project not found.');
      res.json(updated);
    }),
  );

  app.get(
    '/tasks',
    authMiddleware,
    handler((req, res) => {
      const viewer = viewerOf(req);
      const platformSupport = Boolean(req.user!.isSuperAdmin);
      const parts = accessibleCompanyIds(req.user!)
        .filter((companyId) => store.isModuleEnabled(companyId, 'tasks'))
        .map((companyId) => ({ companyId, viewer, platformSupport }));
      const visibleTasks = store.listVisibleTasks(parts);
      // Tasks of a sister company this person is assigned to (a group role may already show some).
      const seen = new Set(visibleTasks.map((t) => t.id));
      const guests = store.listGuestTasks(req.user!).filter((t) => !seen.has(t.id)).map(showGuest);
      res.json([...visibleTasks, ...guests]);
    }),
  );

  /** The weekly report: the tasks this person can see in one company, for the week holding ?start (default this week). */
  app.get(
    '/companies/:companyId/tasks/week',
    authMiddleware,
    handler((req, res) => {
      const { companyId } = req.params;
      requireCompanyAccess(req, companyId);
      if (!store.isModuleEnabled(companyId, 'tasks')) throw new HttpError(404, 'Tasks are switched off in this company.');
      const asked = typeof req.query.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.start) ? new Date(`${req.query.start}T00:00:00Z`) : new Date();
      const start = weekStartOf(asked);
      const end = new Date(start.getTime() + 7 * 864e5);
      const tasks = store.listVisibleTasks([{ companyId, viewer: viewerOf(req), platformSupport: Boolean(req.user!.isSuperAdmin) }]);
      const logged = store.taskTimeInRange(companyId, tasks.map((t) => t.id), start, end);
      res.json(taskWeek(tasks, logged, (uid) => store.getUserById(uid)?.name ?? uid, start, new Date()));
    }),
  );

  app.get(
    '/tasks/:id',
    authMiddleware,
    handler((req, res) => {
      const task = store.getTaskById(req.params.id);
      if (!task) throw new HttpError(404, 'Task not found.');
      res.json(requireTaskWork(req, task) ? showGuest(task) : task);
    }),
  );

  app.get(
    '/companies/:companyId/clients/:clientId/tasks',
    authMiddleware,
    handler((req, res) => {
      requireCompanyAccess(req, req.params.companyId);
      // Tasks the person can see (private ones stay their owner's), in the
      // client's projects that the person can see.
      const companyId = req.params.companyId;
      if (!store.isModuleEnabled(companyId, 'projects')) { res.json([]); return; }
      const viewer = viewerOf(req);
      // The client's work may live in the group (one workplace): read there too, as far as the person reaches.
      const home = store.workHomeOf(companyId);
      const homes = home !== companyId && companyReach(req.user!, home) && store.isModuleEnabled(home, 'projects') ? [companyId, home] : [companyId];
      res.json(homes.flatMap((where) => {
        const projects = visible(viewer, 'projects', where, { alias: 'cp' });
        return store.listVisibleTasks(
          [{ companyId: where, viewer, platformSupport: Boolean(req.user!.isSuperAdmin) }],
          {
            sql: `t.projectId IN (SELECT cp.id FROM projects cp WHERE cp.companyId = ? AND cp.clientId = ? AND ${projects.sql})`,
            params: [where, req.params.clientId, ...projects.params],
          },
        );
      }));
    }),
  );

  app.post(
    '/tasks',
    authMiddleware,
    handler((req, res) => {
      const payload: ReturnType<typeof parseTaskPayload> & { forCompanyId?: string } = parseTaskPayload(req.body);
      placeWork(req, payload);
      requireCompanyAccess(req, payload.companyId!);
      requireModuleOn(payload.companyId!, 'tasks');
      if (payload.projectId) {
        ensureProjectBelongsToCompany(payload.projectId, payload.companyId!);
      }
      ensureAssignable(payload.assignedUserIds || [], payload.companyId!);
      ensureTaskIdsBelongToCompany(payload.dependencies || [], payload.companyId!);
      ensureMilestoneInProject(payload.milestoneId, payload.projectId);
      const task = withActor(req, () =>
        store.createTask({
          title: payload.title!,
          description: payload.description || '',
          status: payload.status || 'To Do',
          priority: payload.priority!,
          createdAt: payload.createdAt ? new Date(payload.createdAt) : new Date(),
          dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
          startDate: payload.startDate ? new Date(payload.startDate) : undefined,
          milestoneId: payload.milestoneId ?? undefined,
          estimateMinutes: payload.estimateMinutes ?? undefined,
          assignedUserIds: payload.assignedUserIds || [],
          tags: payload.tags || [],
          companyId: payload.companyId!,
          forCompanyId: payload.forCompanyId,
          projectId: payload.projectId ?? '',
          color: payload.color,
          dependencies: payload.dependencies || [],
          parentTaskId: payload.parentTaskId,
          // The creator owns the task; used to scope private tasks.
          ownerId: req.user!.id,
          isPrivate: payload.isPrivate ?? false,
          recurrence: payload.recurrence ?? undefined,
          invoiceImage: payload.invoiceImage,
          invoiceVendor: payload.invoiceVendor,
          invoiceNumber: payload.invoiceNumber,
          invoiceAmount: payload.invoiceAmount,
          invoiceDate: payload.invoiceDate ? new Date(payload.invoiceDate) : undefined,
          generatedInvoiceId: payload.generatedInvoiceId,
        }),
      );
      res.status(201).json(task);
    }),
  );

  app.put(
    '/tasks/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getTaskById(req.params.id);
      if (!existing) throw new HttpError(404, 'Task not found.');
      // Only someone who can view the task (its assignees, or a company
      // Manager/Admin/Accountant) may mutate it — mirrors GET isolation.
      if (requireTaskWork(req, existing)) {
        // A guest moves the status of a task that is theirs alone; nothing else.
        const body = asRecord(req.body, 'body');
        if (!guestMayUpdate(existing, body)) throw new HttpError(403, 'You can change the status of a task assigned to you alone, or your own part.');
        const updated = withActor(req, () => store.updateTask(existing.id, { status: parseTaskPayload(body, { partial: true }).status }));
        if (!updated) throw new HttpError(404, 'Task not found.');
        res.json(showGuest(updated));
        return;
      }
      const payload = parseTaskPayload(req.body, { partial: true });
      // A partial edit of one date is checked against the other one already on the task.
      const effStart = payload.startDate === null ? undefined : payload.startDate ?? existing.startDate;
      const effDue = payload.dueDate ?? existing.dueDate;
      if (effStart && effDue && new Date(effStart).getTime() > new Date(effDue).getTime()) {
        throw new HttpError(400, 'The start date must be on or before the due date.');
      }
      const targetCompanyId = payload.companyId || existing.companyId;
      const targetProjectId = payload.projectId || existing.projectId;
      if (targetCompanyId !== existing.companyId) {
        requireCompanyAccess(req, targetCompanyId);
      }
      const targetAssignedUserIds = payload.assignedUserIds ?? existing.assignedUserIds ?? [];
      const targetDependencies = payload.dependencies ?? existing.dependencies ?? [];
      if (targetProjectId) {
        ensureProjectBelongsToCompany(targetProjectId, targetCompanyId);
      }
      ensureAssignable(
        targetAssignedUserIds,
        targetCompanyId,
        targetCompanyId === existing.companyId ? existing.assignedUserIds ?? [] : [],
      );
      ensureTaskIdsBelongToCompany(targetDependencies, targetCompanyId);
      ensureMilestoneInProject(payload.milestoneId, targetProjectId);
      const task = withActor(req, () =>
        store.updateTask(req.params.id, {
          ...payload,
          createdAt: payload.createdAt ? new Date(payload.createdAt) : undefined,
          dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
          startDate: payload.startDate === null ? null : payload.startDate ? new Date(payload.startDate) : undefined,
          invoiceDate: payload.invoiceDate ? new Date(payload.invoiceDate) : undefined,
        }),
      );
      if (!task) throw new HttpError(404, 'Task not found.');
      res.json(task);
    }),
  );

  app.post(
    '/tasks/mark-invoiced',
    authMiddleware,
    handler((req, res) => {
      const body = asRecord(req.body, 'body');
      const taskIds = stringArray(body.taskIds, 'taskIds');
      const invoiceId = requiredString(body.invoiceId, 'invoiceId');
      const tasks = taskIds.map((taskId) => {
        const task = store.getTaskById(taskId);
        if (!task) throw new HttpError(404, `Task ${taskId} not found.`);
        requireTaskViewAccess(req, task);
        return task;
      });
      const companyIds = new Set(tasks.map((task) => task.companyId));
      if (companyIds.size > 1) {
        throw new HttpError(400, 'All tasks must belong to the same company.');
      }
      const companyId = tasks[0]?.companyId;
      const invoice = store.getInvoiceById(invoiceId);
      if (!invoice || !companyId || invoice.companyId !== companyId) {
        throw new HttpError(400, 'Invoice must exist and belong to the same company as the tasks.');
      }
      withActor(req, () => store.markTasksAsInvoiced(taskIds, invoiceId));
      res.json({ success: true });
    }),
  );

  app.get(
    '/tasks/:taskId/comments',
    authMiddleware,
    handler((req, res) => {
      const task = store.getTaskById(req.params.taskId);
      if (!task) throw new HttpError(404, 'Task not found.');
      requireTaskWork(req, task);
      res.json(store.listCommentsByTask(req.params.taskId));
    }),
  );

  app.post(
    '/tasks/:taskId/comments',
    authMiddleware,
    handler((req, res) => {
      const task = store.getTaskById(req.params.taskId);
      if (!task) throw new HttpError(404, 'Task not found.');
      requireTaskWork(req, task);
      const body = asRecord(req.body, 'body');
      const comment = withActor(req, () => store.createComment({
        taskId: req.params.taskId,
        userId: req.user!.id,
        content: requiredString(body.content, 'content', { min: 1 }),
      }));
      // @mentions: tell each person named, but only colleagues who can see the
      // task (a private task's title must not reach anyone else). Assignees
      // already hear about every comment.
      const named = Array.isArray(body.mentionIds) ? body.mentionIds.filter((id): id is string => typeof id === 'string') : [];
      const mentioned = [...new Set(named)]
        .map((id) => store.getUserById(id))
        .filter((u): u is NonNullable<typeof u> => !!u && u.id !== req.user!.id && canAccessCompany(u, task.companyId))
        .filter((u) => !(task.assignedUserIds ?? []).includes(u.id))
        .filter((u) => canViewTask({ user: u } as AuthedRequest, task));
      if (mentioned.length > 0) {
        withActor(req, () => store.notify({
          companyId: task.companyId,
          userIds: mentioned.map((u) => u.id),
          type: 'task_mention',
          title: `${req.user!.name} mentioned you on ${task.title}`,
          body: comment.content.slice(0, 140),
          data: { tKey: 'notif.taskMention.t', bKey: 'notif.taskMention.b', title: task.title, name: req.user!.name },
          link: task.projectId ? `/projects/${task.projectId}` : '/tasks',
          entityType: 'task',
          entityId: task.id,
        }));
      }
      res.status(201).json(comment);
    }),
  );

  // ─── Task time tracking ────────────────────────────────────────────────────

  app.get(
    '/tasks/:taskId/time-entries',
    authMiddleware,
    handler((req, res) => {
      const task = store.getTaskById(req.params.taskId);
      if (!task) throw new HttpError(404, 'Task not found.');
      const guest = requireTaskWork(req, task);
      const entries = store.listTimeEntries(req.params.taskId);
      // Cost comes from each person's rate: not for someone of another company.
      res.json(guest ? entries.map(({ cost: _cost, ...entry }) => entry) : entries);
    }),
  );

  app.post(
    '/tasks/:taskId/time-entries',
    authMiddleware,
    handler((req, res) => {
      const task = store.getTaskById(req.params.taskId);
      if (!task) throw new HttpError(404, 'Task not found.');
      requireTaskWork(req, task);
      const body = asRecord(req.body, 'body');
      const hours = body.hours !== undefined ? requiredNumber(body.hours, 'hours') : undefined;
      const minutes = hours !== undefined ? Math.round(hours * 60) : requiredNumber(body.minutes, 'minutes');
      try {
        const entry = store.createTimeEntry({
          companyId: task.companyId,
          taskId: req.params.taskId,
          userId: req.user!.id,
          minutes,
          spentOn: body.spentOn !== undefined ? optionalDateInput(body.spentOn) : undefined,
          note: optionalString(body.note),
        });
        res.status(201).json(entry);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not log time.');
      }
    }),
  );

  app.delete(
    '/time-entries/:id',
    authMiddleware,
    handler((req, res) => {
      const entry = store.getTimeEntryById(req.params.id);
      if (!entry) throw new HttpError(404, 'Time entry not found.');
      requireModuleOn(entry.companyId, 'tasks');
      // Someone outside the company only while still the task's guest assignee.
      if (!companyReach(req.user!, entry.companyId)) {
        const task = entry.taskId ? store.getTaskById(entry.taskId) : undefined;
        if (!task || !store.isGuestAssignee(req.user!, task)) throw new HttpError(403, 'You do not have access to this company.');
      }
      // Only the logger, or someone allowed to delete others' entries, may delete.
      if (entry.userId !== req.user!.id && !allowsRule(req, entry.companyId, 'TIME_ENTRIES_DELETE_OTHERS')) {
        throw new HttpError(403, 'You can only delete your own time entries.');
      }
      store.deleteTimeEntry(req.params.id);
      res.json({ success: true });
    }),
  );

  // ─── Contacts ────────────────────────────────────────────────────────────

	  app.get(
	    '/companies/:companyId/contacts',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const role = req.query.role as string | undefined;
	      const contacts = store.listContacts(req.params.companyId, role as any, viewerOf(req));
	      // When we last dealt with each one, for the list's "no contact for a month" filter.
	      const lastActivity = store.lastContactActivityByContact(req.params.companyId);
	      // Rate cards: the rate_cards field (authz/mask.ts).
	      res.json(contacts.map((contact) => ({
	        ...maskFor(req, req.params.companyId, 'contact', contact, { moduleLock: true }),
	        lastActivityAt: lastActivity.get(contact.id) ?? null,
	      })));
	    }),
	  );

  // Contacts of the company's book that look like the same one (same tax number or phone): suggestions, nothing merged.
  app.get(
    '/companies/:companyId/contact-book/duplicates',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
      res.json(store.contactBookDuplicates(req.params.companyId, viewerOf(req)));
    }),
  );

  app.get(
    '/companies/:companyId/contacts/export',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
      // The export shows exactly what the list shows: others' private contacts only to those allowed.
      const contacts = store.listContacts(req.params.companyId, undefined, viewerOf(req));
      const csv = toCsv(
        ['name', 'kind', 'email', 'phone', 'address', 'taxNumber', 'roles', 'leadStatus', 'ownerName', 'tags'],
        contacts.map((c) => [
          c.name, c.kind, c.email ?? '', c.phone ?? '', c.address ?? '', c.taxNumber ?? '',
          (c.roles ?? []).join('; '), c.leadStatus ?? '', c.ownerName ?? '', (c.tags ?? []).join('; '),
        ]),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="contacts.csv"');
      res.send(csv);
    }),
  );

  app.post(
    '/companies/:companyId/contacts/import',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const body = asRecord(req.body, 'body');
      const rows = Array.isArray(body.rows) ? body.rows : [];
      let created = 0;
      const errors: Array<{ row: number; error: string }> = [];
      rows.forEach((raw, index) => {
        try {
          const row = asRecord(raw, `rows[${index}]`);
          withActor(req, () =>
            store.createContact({
              companyId: req.params.companyId,
              name: requiredString(row.name, 'name', { min: 1 }),
              kind: (optionalString(row.kind) as any) || 'Organization',
              email: optionalString(row.email),
              phone: optionalString(row.phone),
              address: optionalString(row.address),
              taxNumber: optionalString(row.taxNumber),
            }),
          );
          created += 1;
        } catch (error) {
          errors.push({ row: index + 1, error: error instanceof Error ? error.message : 'Invalid row' });
        }
      });
      res.json({ created, failed: errors.length, errors: errors.slice(0, 50) });
    }),
  );

  app.get(
    '/companies/:companyId/influencers/export',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
      const showPricing = seesField(req, req.params.companyId, 'rate_cards', { moduleLock: true });
      // Exactly the influencers the contact list shows this person.
      const influencers = store.listContacts(req.params.companyId, 'Influencer' as any, viewerOf(req));
      const columns = showPricing ? INFLUENCER_CSV_COLUMNS : INFLUENCER_CSV_COLUMNS.filter((col) => col !== 'rateCard');
      const csv = toCsv(columns, influencers.map((c) => influencerCsvRow(c, columns)));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="influencers.csv"');
      res.send(csv);
    }),
  );

  // A row updates the influencer it matches (by handle, else email) and otherwise creates one (influencers/csv.ts).
  app.post(
    '/companies/:companyId/influencers/import',
    authMiddleware,
    handler((req, res) => {
      const { companyId } = req.params;
      requireCompanyRoles(req, companyId, ['Admin', 'Manager', 'Accountant']);
      const body = asRecord(req.body, 'body');
      const rows = Array.isArray(body.rows) ? body.rows : [];
      // A rate card in any row is a write of the rate_cards field.
      for (const r of rows) {
        if (r && typeof r === 'object') requireFieldEdits(req, req.params.companyId, 'contact', { rateCardAmount: (r as Record<string, unknown>).rateCard }, 'create');
      }
      const imported = importInfluencerRows(store, companyId, rows, {
        create: (input) => withActor(req, () => store.createContact(input)),
        update: (id, input) => withActor(req, () => store.updateContact(id, input)),
      });
      fetchNewInfluencers(companyId);
      res.json(imported);

    }),
  );

  app.post(
    '/companies/:companyId/contacts',
    authMiddleware,
    handler((req, res) => {
	      const { companyId } = req.params;
	      requireCompanyRoles(req, companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const body = asRecord(req.body, 'body');
	      requireFieldEdits(req, companyId, 'contact', body, 'create');
	      const managesAll = allowsRule(req, companyId, 'CONTACTS_ALL_WRITE');
	      const influencerAccounts = parseInfluencerAccounts(body.influencerAccounts);
	      if (Array.isArray(body.roles) && body.roles.includes('Influencer')) {
	        assertNoHandleClash(store, companyId, {
	          influencerPlatform: optionalString(body.influencerPlatform),
	          influencerHandle: cleanHandle(body.influencerHandle),
	          influencerAccounts,
	        });
	      }
	      let contact;
	      try {
	      contact = store.createContact({
        companyId,
        kind: (optionalString(body.kind) as any) ?? 'Organization',
        name: requiredString(nameOf(body), 'name'),
        ...parseNameSides(body),
        legalName: optionalString(body.legalName),
        contactPerson: optionalString(body.contactPerson),
        email: optionalString(body.email),
        phone: optionalString(body.phone),
        address: optionalString(body.address),
        taxNumber: optionalString(body.taxNumber),
		        tags: Array.isArray(body.tags) ? body.tags : undefined,
		        notes: optionalString(body.notes),
		        roles: Array.isArray(body.roles) ? body.roles : undefined,
		        leadStatus: body.leadStatus !== undefined ? enumValue(body.leadStatus, 'leadStatus', leadStatuses) : undefined,
		        leadSource: body.leadSource !== undefined ? enumValue(body.leadSource, 'leadSource', leadSources) : undefined,
		        priority: body.priority !== undefined ? enumValue(body.priority, 'priority', contactPriorities) : undefined,
		        ownerUserId: !managesAll ? req.user!.id : optionalString(body.ownerUserId),
		        ownerName: !managesAll ? req.user!.name : optionalString(body.ownerName),
		        visibility: body.visibility !== undefined ? enumValue(body.visibility, 'visibility', ['Public', 'Private'] as const) : undefined,
		        nextFollowupDate: body.nextFollowupDate ? new Date(optionalDateInput(body.nextFollowupDate)!) : undefined,
		        nextFollowupNote: optionalString(body.nextFollowupNote),
		        influencerPlatform: optionalString(body.influencerPlatform),
	        influencerHandle: cleanHandle(body.influencerHandle),
	        influencerNiche: normalizeNiches(optionalString(body.influencerNiche)) ?? undefined,
	        followerCount: optionalNumber(body.followerCount),
	        engagementRate: optionalNumber(body.engagementRate),
	        rateCardAmount: optionalNumber(body.rateCardAmount),
	        location: optionalString(body.location),
	        languages: Array.isArray(body.languages) ? body.languages.map((item, index) => requiredString(item, `languages[${index}]`)) : undefined,
	        availabilityStatus: optionalString(body.availabilityStatus),
	        influencerAccounts,
	        customFields: optionalCustomFields(body.customFields),
	      });
	      } catch (error: any) {
	        if (error instanceof HttpError) throw error;
	        throw new HttpError(400, error?.message || 'Could not create contact.');
	      }
      // A new influencer's Instagram profile is fetched straight away (portal company);
      // the page waits for its figures when this says so.
      const profileFetching = contact.roles?.includes('Influencer') ? fetchNewInfluencers(companyId) : false;
      res.status(201).json({ ...maskFor(req, companyId, 'contact', contact), profileFetching });
    }),
  );

  app.get(
    '/contacts/:id',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) { res.status(404).json({ error: 'Not found' }); return; }
      const at = requireBookRoles(req, contact.companyId, companyManagementRoles, { visibleContactId: contact.id });
      res.json(maskFor(req, at, 'contact', contact));
    }),
  );

  app.put(
    '/contacts/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getContactById(req.params.id);
      if (!existing) { res.status(404).json({ error: 'Not found' }); return; }
      const at = requireBookRoles(req, existing.companyId, companyManagementRoles, { visibleContactId: existing.id, notFound: 'Contact not found.' });
      const body = asRecord(req.body, 'body');
      requireFieldEdits(req, at, 'contact', body, existing);
      const influencerAccounts = body.influencerAccounts !== undefined ? parseInfluencerAccounts(body.influencerAccounts) : undefined;
      if (existing.roles?.includes('Influencer')) {
        assertNoHandleClash(store, existing.companyId, {
          influencerPlatform: body.influencerPlatform !== undefined ? optionalString(body.influencerPlatform) : existing.influencerPlatform,
          influencerHandle: body.influencerHandle !== undefined ? cleanHandle(body.influencerHandle) : existing.influencerHandle,
          influencerAccounts: influencerAccounts ?? existing.influencerAccounts,
        }, existing);
      }
      let contact;
      try {
      contact = store.updateContact(req.params.id, {
        kind: optionalString(body.kind) as any,
        name: optionalString(body.name),
        ...parseNameSides(body),
        legalName: clearableString(body, 'legalName'),
        contactPerson: clearableString(body, 'contactPerson'),
        email: clearableString(body, 'email'),
        phone: clearableString(body, 'phone'),
        address: clearableString(body, 'address'),
        taxNumber: clearableString(body, 'taxNumber'),
	        tags: Array.isArray(body.tags) ? body.tags : undefined,
	        notes: clearableString(body, 'notes'),
	        influencerPlatform: clearableString(body, 'influencerPlatform'),
	        influencerHandle: (() => { const v = clearableString(body, 'influencerHandle'); return v ? cleanHandle(v) ?? null : v; })(),
	        influencerNiche: (() => { const v = clearableString(body, 'influencerNiche'); return v ? normalizeNiches(v) ?? null : v; })(),
	        followerCount: clearableNumber(body, 'followerCount'),
	        engagementRate: clearableNumber(body, 'engagementRate'),
	        rateCardAmount: clearableNumber(body, 'rateCardAmount'),
	        location: clearableString(body, 'location'),
	        languages: body.languages !== undefined
	          ? requiredArray(body.languages, 'languages').map((item, index) => requiredString(item, `languages[${index}]`))
	          : undefined,
	        availabilityStatus: clearableString(body, 'availabilityStatus'),
	        influencerAccounts: influencerAccounts,
	        customFields: body.customFields !== undefined ? optionalCustomFields(body.customFields) : undefined,
	      });
	      } catch (error: any) {
	        if (error instanceof HttpError) throw error;
	        throw new HttpError(400, error?.message || 'Could not update contact.');
	      }
      // An Instagram account added or changed in an edit is fetched now.
      if (contact.roles?.includes('Influencer') && (body.influencerAccounts !== undefined || body.influencerHandle !== undefined)) {
        fetchNewInfluencers(existing.companyId);
      }
      // Shared fields follow to the same contact in other group companies the editor may edit.
      const linkedSkipped = followLinks(routeContext, req, 'contact', contact, Object.keys(body));
      res.json({ ...maskFor(req, at, 'contact', contact), linkedSkipped });
    }),
  );

  // Where we pay a contact (influencer, vendor): the payout_details field, edited on its own.
  app.put(
    '/contacts/:id/payout-accounts',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getContactById(req.params.id);
      if (!existing) throw new HttpError(404, 'Contact not found.');
      const at = requireBookRoles(req, existing.companyId, companyManagementRoles, { visibleContactId: existing.id, notFound: 'Contact not found.' });
      const body = asRecord(req.body, 'body');
      const accounts = parsePayoutAccounts(body.payoutAccounts, existing.payoutAccounts ?? []);
      requireFieldEdits(req, at, 'contact', { payoutAccounts: accounts }, existing);
      const updated = withActor(req, () => store.setContactPayoutAccounts(existing.id, accounts));
      res.json(maskFor(req, at, 'contact', updated));
    }),
  );

  app.post(
    '/contacts/:id/roles',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) { res.status(404).json({ error: 'Not found' }); return; }
      const at = requireBookRoles(req, contact.companyId, companyManagementRoles, { visibleContactId: contact.id, notFound: 'Contact not found.' });
      const body = asRecord(req.body, 'body');
      const role = requiredString(body.role, 'role') as any;
      if (role === 'Influencer' && !contact.roles?.includes('Influencer')) assertNoHandleClash(store, contact.companyId, contact);
      store.addContactRole(req.params.id, contact.companyId, role, 'Manual');
      if (role === 'Influencer') fetchNewInfluencers(contact.companyId);
      res.json(maskFor(req, at, 'contact', store.getContactById(req.params.id)));
    }),
  );

  /**
   * Contact 360° summary — all records linked to a contact, used by the
   * WhatsApp inbox detail panel and contact pages. Read-only.
   */
  app.get(
    '/contacts/:id/summary',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) throw new HttpError(404, 'Contact not found.');
      const summaryRoles: UserRole[] = ['Admin', 'Manager', 'Accountant', 'Employee'];
      // A private contact the person may not see does not exist for them.
      const at = requireBookRoles(req, contact.companyId, summaryRoles, { visibleContactId: contact.id, notFound: 'Contact not found.' });
      // A contact of a group's book: its records in every company of the book this person may open there (a union, never more).
      const summaryCompanies = store.contactBookMembers(contact.companyId).length > 1
        ? store.contactBookMembers(contact.companyId).filter((id) => {
          try { requireCompanyRoles(req, id, summaryRoles); return canSee(req, 'contacts', id, contact.id); } catch { return false; }
        })
        : [at];
      const sectionsOf = (companyId: string) => {
        // Sections from a module the company switched off stay empty.
        const on = (module: string) => store.isModuleEnabled(companyId, module);
        // Clients and suppliers are contact-backed: the "client" id an invoice/order
        // carries is `contact.clientId || contact.id` (see contactToClient), and the
        // supplier id is `contact.supplierId || contact.id`. A contact created in the
        // CRM without an explicit clientId is still a valid client — its own id is the
        // client id used across invoices, sales orders, and projects. Matching only on
        // contact.clientId therefore misses every unlinked contact and shows all zeros.
        const linkedClientId = contact.clientId || contact.id;
        const linkedSupplierId = contact.supplierId || contact.id;

        const invoices = (on('invoices') ? store.listInvoices(companyId) : ([] as ReturnType<typeof store.listInvoices>))
          .filter(
            (inv) =>
              inv.contactId === contact.id ||
              (linkedClientId && inv.clientId === linkedClientId),
          );
        const salesOrders = (on('sales') ? store.listSalesOrders(companyId) : ([] as ReturnType<typeof store.listSalesOrders>))
          .filter(
            (order) =>
              order.contactId === contact.id ||
              (linkedClientId && order.clientId === linkedClientId),
          );
        const purchaseOrders = (on('purchasing') ? store.listPurchaseOrders(companyId) : ([] as ReturnType<typeof store.listPurchaseOrders>))
          .filter((po) => po.supplierId === linkedSupplierId || (po as { contactId?: string }).contactId === contact.id);

        // Work this contact is paid for: campaign deliverables they deliver (the
        // vendor, else the influencer on it). Their bills are this contact's
        // payouts even when the bill names no supplier (bills made before the
        // supplier id was set on them).
        const paidWork = on('campaigns') ? store.listPaidWorkOf(companyId, contact.id) : [];
        const payoutBillIds = new Set(paidWork.map((d) => d.vendorBillId).filter((id): id is string => Boolean(id)));
        const vendorBills = (on('vendor-bills') ? store.listVendorBills(companyId) : ([] as ReturnType<typeof store.listVendorBills>))
          .filter((bill) => bill.supplierId === linkedSupplierId || payoutBillIds.has(bill.id));

        // Campaigns: the client's own, and those this contact works on.
        const workCampaignIds = new Set(paidWork.map((d) => d.campaignId));
        const campaigns = on('campaigns')
          ? store.listCrmCampaigns(companyId, true, viewerOf(req)).filter((cmp) => cmp.contactId === contact.id || workCampaignIds.has(cmp.id))
          : [];
        const visibleCampaignIds = new Set(campaigns.map((cmp) => cmp.id));
        // What we pay for each piece is the influencer's rate: the rate_cards field.
        const showCost = seesField(req, companyId, 'rate_cards', { moduleLock: true });
        const deliverables = paidWork
          .filter((d) => visibleCampaignIds.has(d.campaignId))
          .map((d) => ({ ...d, cost: showCost ? d.cost : undefined }));
        const quotations = (on('sales') ? store.listQuotations(companyId) : ([] as ReturnType<typeof store.listQuotations>))
          .filter((q) => q.contactId === contact.id || q.clientId === linkedClientId);
        // What they paid us, newest first, for the statement on the contact page.
        const payments = invoices
          .flatMap((inv) => store.listPayments(inv.id).map((p) => ({
            id: p.id, invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: p.amount, method: p.method ?? null,
            paidAt: p.paidAt, currency: inv.currency, exchangeRate: inv.exchangeRate ?? 1,
          })))
          .sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());
        // When we last dealt with them: the latest call, meeting or message logged against the contact.
        const lastActivityAt = store.lastContactActivityAt(companyId, contact.id);
        // Opportunities and projects: only those the person may see (authz/visible.ts).
        const opportunities = (on('crm') ? store.listOpportunities(companyId, viewerOf(req)) : ([] as ReturnType<typeof store.listOpportunities>))
          .filter((opp) => opp.contactId === contact.id);
        const projects = linkedClientId && on('projects')
          ? store.listVisibleProjects([{ companyId, viewer: viewerOf(req) }], { sql: 'p.clientId = ?', params: [linkedClientId] })
          : [];
        return { invoices, salesOrders, purchaseOrders, vendorBills, campaigns, deliverables, quotations, payments, opportunities, projects, lastActivityAt };
      };
      const parts = summaryCompanies.map(sectionsOf);
      const all = <K extends keyof ReturnType<typeof sectionsOf>>(key: K) => parts.flatMap((part) => part[key] as any[]) as ReturnType<typeof sectionsOf>[K];
      const invoices = all('invoices');
      const salesOrders = all('salesOrders');
      const purchaseOrders = all('purchaseOrders');
      const vendorBills = all('vendorBills');
      const campaigns = all('campaigns');
      const deliverables = all('deliverables');
      const quotations = all('quotations');
      const payments = all('payments').sort((x, y) => y.paidAt.getTime() - x.paidAt.getTime());
      const opportunities = all('opportunities');
      const projects = all('projects');
      const lastActivityAt = parts.map((part) => part.lastActivityAt).filter((v): v is string => Boolean(v)).sort().pop() ?? null;

      const totals = {
        invoiceCount: invoices.length,
        // In the company currency: a foreign invoice counts at its rate.
        invoiceOutstanding: invoices.reduce(
          (sum, inv) => sum + (inv.outstandingAmount || 0) * (inv.exchangeRate || 1),
          0,
        ),
        invoiceTotal: invoices.reduce((sum, inv) => sum + (inv.total || 0) * (inv.exchangeRate || 1), 0),
        salesOrderCount: salesOrders.length,
        salesOrderTotal: salesOrders.reduce(
          (sum, so) => sum + (so.totalAmount || 0),
          0,
        ),
        purchaseOrderCount: purchaseOrders.length,
        vendorBillCount: vendorBills.length,
        vendorBillOutstanding: vendorBills.reduce(
          (sum, bill) => sum + (bill.outstandingAmount || 0),
          0,
        ),
        vendorBillPaid: vendorBills.reduce((sum, bill) => sum + (bill.paidAmount || 0), 0),
        campaignCount: campaigns.length,
        deliverableCount: deliverables.length,
        quotationCount: quotations.length,
        // In the company currency, like invoiceTotal.
        paymentTotal: payments.reduce((sum, p) => sum + p.amount * (p.exchangeRate || 1), 0),
        opportunityCount: opportunities.length,
        projectCount: projects.length,
      };

      res.json({
        contact: maskFor(req, at, 'contact', contact, { moduleLock: true }),
        totals,
        invoices: invoices.slice(0, 50),
        salesOrders: salesOrders.slice(0, 50),
        purchaseOrders: purchaseOrders.slice(0, 50),
        vendorBills: vendorBills.slice(0, 50),
        opportunities: opportunities.slice(0, 50),
        projects: projects.slice(0, 50),
        campaigns: campaigns.slice(0, 50).map((cmp) => ({
          id: cmp.id, name: cmp.name, status: cmp.status, startDate: cmp.startDate, endDate: cmp.endDate,
          // The client's own campaign, or one the contact works on.
          relation: cmp.contactId === contact.id ? 'client' : 'work',
        })),
        deliverables: deliverables.slice(0, 50),
        quotations: quotations.slice(0, 50),
        payments: payments.slice(0, 100),
        lastActivityAt,
        // A contact of a group's book: the company of the book whose rules answered for this person (its people, fields, files).
        workingCompanyId: at,
        // The same contact in other companies of the group that the person may open (wave 3).
        alsoIn: store.linkedCopies('contact', contact.id)
          .filter((copy) => accessibleCompanyIds(req.user!).includes(copy.companyId) && canSee(req, 'contacts', copy.companyId, copy.id))
          .map((copy) => ({ id: copy.id, companyId: copy.companyId, companyName: store.getCompanyById(copy.companyId)?.name ?? '' })),
      });
    }),
  );

  app.delete(
    '/contacts/:id/roles/:role',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) { res.status(404).json({ error: 'Not found' }); return; }
      const at = requireBookRoles(req, contact.companyId, companyManagementRoles, { visibleContactId: contact.id, notFound: 'Contact not found.' });
      store.removeContactRole(req.params.id, req.params.role as any);
      res.json(maskFor(req, at, 'contact', store.getContactById(req.params.id)));
    }),
  );

  app.delete(
    '/contacts/:id',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) { res.status(404).json({ error: 'Not found' }); return; }
      const at = requireBookRoles(req, contact.companyId, companyManagementRoles, { visibleContactId: contact.id, notFound: 'Contact not found.' });
      // Say what still uses it, by kind and count, so the page can explain in the reader's language.
      const blockers = store.contactReferences(contact.id);
      if (blockers.length > 0) {
        throw new HttpError(409, `This contact is still used by ${blockers.map((b) => `${b.count} ${b.key.replace(/_/g, ' ')}`).join(', ')}. Remove or reassign those first.`, {
          code: 'contact_in_use', blockers,
        });
      }
      store.deleteContact(req.params.id);
      res.status(204).end();
    }),
  );

  // ─── CRM: Activities ─────────────────────────────────────────────────────

  app.post(
    '/contacts/:id/activities',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) { res.status(404).json({ error: 'Not found' }); return; }
      // Logged in the company where the person works with the contact (a group's book contact is shared).
      const at = requireBookRoles(req, contact.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const activity = withActor(req, () =>
        store.createCrmActivity({
          companyId: at,
          contactId: req.params.id,
          category: enumValue(body.category, 'category', activityCategories),
          summary: requiredString(body.summary, 'summary', { min: 1 }),
          outcome: optionalString(body.outcome),
          nextAction: optionalString(body.nextAction),
          nextActionDueDate: body.nextActionDueDate
            ? new Date(optionalDateInput(body.nextActionDueDate)!)
            : undefined,
          durationMinutes: body.durationMinutes ? optionalNumber(body.durationMinutes) : undefined,
        }),
      );
      res.status(201).json(activity);
    }),
  );

  app.get(
    '/contacts/:id/activities',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) { res.status(404).json({ error: 'Not found' }); return; }
      const at = requireBookRoles(req, contact.companyId, companyManagementRoles, { visibleContactId: contact.id });
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      // A group's book contact: what was logged with it in every company of the book this person may open.
      const from = store.contactBookMembers(contact.companyId).length > 1
        ? store.contactBookMembers(contact.companyId).filter((id) => {
          try { requireCompanyRoles(req, id, companyManagementRoles); return true; } catch { return false; }
        })
        : [at];
      const events = from.flatMap((id) => store.listActivityEvents(id, { entityType: 'contact', entityId: req.params.id, limit }))
        .sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime())
        .slice(0, limit);
      res.json(events.map((event) => maskEvent(req, event)));
    }),
  );

  // PATCH for CRM-specific contact fields (leadStatus, priority, followup, etc.)
  app.patch(
    '/contacts/:id',
    authMiddleware,
    handler((req, res) => {
      const contact = store.getContactById(req.params.id);
      if (!contact) { res.status(404).json({ error: 'Not found' }); return; }
      const at = requireBookRoles(req, contact.companyId, ['Admin', 'Manager', 'Employee', 'Accountant'], { visibleContactId: contact.id });
      const managesAll = allowsRule(req, at, 'CONTACTS_ALL_WRITE');
      // Employees can only patch contacts they own
      if (!managesAll && contact.ownerUserId && contact.ownerUserId !== req.user!.id) {
        throw new HttpError(403, 'You can only update your own contacts.');
      }
      const body = asRecord(req.body, 'body');
      const updated = store.updateContact(req.params.id, {
        leadStatus: clearableString(body, 'leadStatus') === null ? null : body.leadStatus !== undefined ? enumValue(body.leadStatus, 'leadStatus', leadStatuses) : undefined,
        leadSource: clearableString(body, 'leadSource') === null ? null : body.leadSource !== undefined ? enumValue(body.leadSource, 'leadSource', leadSources) : undefined,
        priority: clearableString(body, 'priority') === null ? null : body.priority !== undefined ? enumValue(body.priority, 'priority', contactPriorities) : undefined,
        ownerUserId: clearableString(body, 'ownerUserId'),
        ownerName: clearableString(body, 'ownerName'),
        nextFollowupDate:
          body.nextFollowupDate !== undefined
            ? body.nextFollowupDate
              ? new Date(optionalDateInput(body.nextFollowupDate)!)
              : null
            : undefined,
        nextFollowupNote: clearableString(body, 'nextFollowupNote'),
        visibility: body.visibility !== undefined ? enumValue(body.visibility, 'visibility', ['Public', 'Private'] as const) : undefined,
      });
      res.json(maskFor(req, at, 'contact', updated));
    }),
  );

  // ─── CRM: Follow-ups ─────────────────────────────────────────────────────

	  // Mark a single follow-up as done. The id is either the activity_event
	  // id, or the "contact:<id>" synthetic id for contact-level follow-ups.
	  app.post(
	    '/followups/:id/done',
	    authMiddleware,
	    handler((req, res) => {
	      const rawId = req.params.id;
	      if (rawId.startsWith('contact:')) {
	        const contactId = rawId.slice('contact:'.length);
	        const contact = store.getContactById(contactId);
	        if (!contact) throw new HttpError(404, 'Contact not found.');
	        const at = requireBookRoles(req, contact.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	        const updated = store.updateContact(contactId, {
	          nextFollowupDate: null,
	          nextFollowupNote: '',
	        });
	        res.json(maskFor(req, at, 'contact', updated));
	        return;
	      }
		      const followup = store.getFollowupById(rawId);
	      if (!followup) throw new HttpError(404, 'Follow-up not found.');
	      requireCompanyRoles(req, followup.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const body = asRecord(req.body, 'body');
	      const updated = withActor(req, () =>
	        store.completeFollowup(rawId, {
	          outcome: body.outcome !== undefined ? enumValue(body.outcome, 'outcome', followUpOutcomes) : undefined,
	          outcomeNote: optionalString(body.outcomeNote),
	          completedByUserId: req.user!.id,
	        }),
	      );
	      res.json(updated);
	    }),
	  );

	  // Reschedule a follow-up to a later date.
	  app.post(
	    '/followups/:id/reschedule',
	    authMiddleware,
	    handler((req, res) => {
	      const rawId = req.params.id;
	      const body = asRecord(req.body, 'body');
	      const dueDateStr = requiredString(body.nextActionDueDate, 'nextActionDueDate');
	      const dueDate = new Date(dueDateStr);
	      if (Number.isNaN(dueDate.getTime())) {
	        throw new HttpError(400, 'Invalid date.');
	      }
	      if (rawId.startsWith('contact:')) {
	        const contactId = rawId.slice('contact:'.length);
	        const contact = store.getContactById(contactId);
	        if (!contact) throw new HttpError(404, 'Contact not found.');
	        const at = requireBookRoles(req, contact.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	        const updated = store.updateContact(contactId, {
	          nextFollowupDate: dueDate,
	          nextFollowupNote: optionalString(body.nextAction) ?? contact.nextFollowupNote,
	        });
	        res.json(maskFor(req, at, 'contact', updated));
	        return;
	      }
		      const followup = store.getFollowupById(rawId);
	      if (!followup) throw new HttpError(404, 'Follow-up not found.');
	      requireCompanyRoles(req, followup.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const updated = withActor(req, () =>
	        store.rescheduleFollowupEntity(rawId, dueDate, optionalString(body.nextAction)),
	      );
	      res.json(updated);
	    }),
	  );

  const crmRoles: UserRole[] = ['Admin', 'Manager', 'Employee', 'Accountant'];
  const loadFollowup = (req: AuthedRequest) => {
    const f = store.getFollowupById(req.params.id);
    if (!f) throw new HttpError(404, 'Follow-up not found.');
    requireCompanyRoles(req, f.companyId, crmRoles);
    return f;
  };

  // Create a follow-up (manual). Owner defaults to the current user; set
  // ownerUserId to assign it to a teammate.
  app.post(
    '/companies/:companyId/followups',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, crmRoles);
      const body = asRecord(req.body, 'body');
      const entityType = body.entityType !== undefined
        ? enumValue(body.entityType, 'entityType', followUpEntityTypes)
        : 'contact';
      const entityId = requiredString(body.entityId, 'entityId');
      if (entityType === 'contact') {
        const c = store.getContactById(entityId);
        if (!c || !store.sameContactBook(c.companyId, req.params.companyId)) throw new HttpError(404, 'Contact not found.');
      }
      const ownerUserId = optionalString(body.ownerUserId) ?? req.user!.id;
      const owner = store.getUserById(ownerUserId);
      const created = withActor(req, () =>
        store.createFollowup({
          companyId: req.params.companyId,
          entityType,
          entityId,
          title: optionalString(body.title),
          type: optionalString(body.type),
          channel: body.channel !== undefined ? enumValue(body.channel, 'channel', followUpChannels) : undefined,
          priority: body.priority !== undefined ? enumValue(body.priority, 'priority', followUpPriorities) : undefined,
          ownerUserId,
          ownerName: owner?.name,
          dueAt: optionalDateInput(body.dueAt),
          notes: optionalString(body.notes),
          sourceTrigger: 'manual',
        }),
      );
      res.status(201).json(created);
    }),
  );

  app.patch(
    '/followups/:id',
    authMiddleware,
    handler((req, res) => {
      loadFollowup(req);
      const body = asRecord(req.body, 'body');
      const updated = withActor(req, () =>
        store.updateFollowup(req.params.id, {
          title: body.title !== undefined ? optionalString(body.title) : undefined,
          type: body.type !== undefined ? optionalString(body.type) : undefined,
          channel: body.channel !== undefined ? (body.channel ? enumValue(body.channel, 'channel', followUpChannels) : null) : undefined,
          priority: body.priority !== undefined ? enumValue(body.priority, 'priority', followUpPriorities) : undefined,
          ownerUserId: body.ownerUserId !== undefined ? (optionalString(body.ownerUserId) ?? null) : undefined,
          dueAt: body.dueAt !== undefined ? (optionalDateInput(body.dueAt) ?? null) : undefined,
          notes: body.notes !== undefined ? (optionalString(body.notes) ?? null) : undefined,
        }),
      );
      res.json(updated);
    }),
  );

  app.post(
    '/followups/:id/snooze',
    authMiddleware,
    handler((req, res) => {
      loadFollowup(req);
      const body = asRecord(req.body, 'body');
      const until = new Date(requiredDateInput(body.until, 'until'));
      const updated = withActor(req, () => store.snoozeFollowup(req.params.id, until));
      res.json(updated);
    }),
  );

  app.post(
    '/followups/:id/reassign',
    authMiddleware,
    handler((req, res) => {
      const f = loadFollowup(req);
      // Reassigning to another person is a team action — Admin/Manager only.
      requireCompanyRoles(req, f.companyId, ['Admin', 'Manager']);
      const body = asRecord(req.body, 'body');
      const updated = withActor(req, () => store.reassignFollowup(req.params.id, requiredString(body.ownerUserId, 'ownerUserId')));
      res.json(updated);
    }),
  );

  // Invite a teammate to collaborate on a follow-up (additive — not a transfer
  // of ownership). Any CRM user in the company can share, including Employees.
  app.post(
    '/followups/:id/assignees',
    authMiddleware,
    handler((req, res) => {
      const f = loadFollowup(req);
      const body = asRecord(req.body, 'body');
      const userId = requiredString(body.userId, 'userId');
      const member = store.getUserById(userId);
      if (!member || !(member.companyIds?.includes(f.companyId) || store.platformReach(userId).includes(f.companyId))) {
        throw new HttpError(400, 'User is not a member of this company.');
      }
      const updated = withActor(req, () => store.addFollowupAssignee(req.params.id, userId, req.user!.id));
      res.json(updated);
    }),
  );

  app.delete(
    '/followups/:id/assignees/:userId',
    authMiddleware,
    handler((req, res) => {
      loadFollowup(req);
      const updated = withActor(req, () => store.removeFollowupAssignee(req.params.id, req.params.userId));
      res.json(updated);
    }),
  );

  // Complete with a structured outcome, optionally scheduling the next touch in
  // the same call (the "never dropped" loop).
  app.post(
    '/followups/:id/complete',
    authMiddleware,
    handler((req, res) => {
      const existing = loadFollowup(req);
      const body = asRecord(req.body, 'body');
      const updated = withActor(req, () =>
        store.completeFollowup(req.params.id, {
          outcome: body.outcome !== undefined ? enumValue(body.outcome, 'outcome', followUpOutcomes) : undefined,
          outcomeNote: optionalString(body.outcomeNote),
          completedByUserId: req.user!.id,
        }),
      );
      let next = null;
      const nextBody = body.next !== undefined ? asRecord(body.next, 'next') : null;
      if (nextBody && nextBody.dueAt) {
        next = withActor(req, () =>
          store.createFollowup({
            companyId: existing.companyId,
            entityType: existing.entityType,
            entityId: existing.entityId,
            title: optionalString(nextBody.title) ?? existing.title,
            type: optionalString(nextBody.type) ?? existing.type,
            channel: nextBody.channel !== undefined ? enumValue(nextBody.channel, 'channel', followUpChannels) : existing.channel,
            priority: nextBody.priority !== undefined ? enumValue(nextBody.priority, 'priority', followUpPriorities) : existing.priority,
            ownerUserId: existing.ownerUserId,
            ownerName: existing.ownerName,
            dueAt: optionalDateInput(nextBody.dueAt),
            sourceTrigger: 'manual',
          }),
        );
      }
      res.json({ completed: updated, next });
    }),
  );

	  app.post(
	    '/companies/:companyId/followups/sweep-overdue',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
	      const created = store.sweepOverdueInvoiceFollowups(req.params.companyId);
	      res.json({ created });
	    }),
	  );

	  app.get(
	    '/companies/:companyId/followups',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const contactId = optionalString(req.query.contactId);
	      // What the person may see is decided by authz/visible.ts (own = theirs,
	      // invited or shared with them; team = their line's; company = all). An
	      // owner asked for only narrows that set.
	      const viewer = viewerOf(req);
	      const ownerUserId = optionalString(req.query.ownerUserId);
	      const overdueParam = req.query.overdue;
      const overdue = overdueParam === 'true' ? true : overdueParam === 'false' ? false : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const followups = store.listFollowups(req.params.companyId, { contactId, ownerUserId, overdue, limit, viewer });
      // Enrich with the contact behind the follow-up, and a label for what it is
      // actually about. A collections queue that cannot name the invoice, or that
      // reports every row as a deleted contact because invoices have none, is not
      // a worklist anyone can act on.
      const enriched = followups.map((f) => {
        let contact = store.getContactById(f.entityId);
        let entityLabel: string | undefined;
        let entityAmount: number | undefined;

        if (f.entityType === 'opportunity') {
          const opp = store.getOpportunityById(f.entityId);
          if (opp && canSee(req, 'opportunities', opp.companyId, opp.id)) {
            entityLabel = opp.title;
            if (!contact && opp.contactId) contact = store.getContactById(opp.contactId);
          }
        } else if (f.entityType === 'invoice') {
          const invoice = store.getInvoiceById(f.entityId);
          if (invoice) {
            entityLabel = invoice.invoiceNumber;
            entityAmount = invoice.outstandingAmount ?? invoice.total;
            if (!contact && invoice.clientId) contact = store.getContactById(invoice.clientId);
          }
        }

        // A contact the person may not see is not named (a private one stays private).
        if (contact && !canSee(req, 'contacts', contact.companyId, contact.id)) contact = undefined;
        return {
          ...f,
          // Picked fields only: no sensitive field rides along.
          contact: contact
            ? { id: contact.id, name: contact.name, email: contact.email, phone: contact.phone, roles: contact.roles }
            : null,
          entityLabel,
          entityAmount,
        };
      });
	      res.json(enriched);
	    }),
	  );

  // ─── Follow-ups: manager command center (Admin/Manager only) ──────────────
  app.get(
    '/companies/:companyId/followups/workload',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager']);
      res.json(store.followupWorkload(req.params.companyId, viewerOf(req)));
    }),
  );

  app.get(
    '/companies/:companyId/followups/coverage-gaps',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager']);
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      res.json(store.followupCoverageGaps(req.params.companyId, limit, viewerOf(req)));
    }),
  );

  app.post(
    '/companies/:companyId/followups/bulk-reassign',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager']);
      const body = asRecord(req.body, 'body');
      const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).map((x) => String(x)) : undefined;
      const toUserIds = Array.isArray(body.toUserIds) ? (body.toUserIds as unknown[]).map((x) => String(x)) : undefined;
      const result = withActor(req, () =>
        store.bulkReassignFollowups(req.params.companyId, {
          ids,
          fromUserId: optionalString(body.fromUserId),
          onlyOverdue: body.onlyOverdue === true,
          toUserId: optionalString(body.toUserId),
          toUserIds,
        }),
      );
      res.json(result);
    }),
  );

		  // ─── CRM: Opportunities ──────────────────────────────────────────────────

		  app.get(
		    '/companies/:companyId/crm-dashboard',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const ownerParam = optionalString(req.query.ownerUserId);
		      const ownerUserId = ownerParam === 'me' ? req.user!.id : ownerParam;
		      // Someone else's figures: CRM_ALL_READ (crm.view at company scope;
		      // management today), or a team scope that reaches them.
		      const viewer = viewerOf(req);
		      if (ownerUserId && ownerUserId !== req.user!.id) {
		        const inTeam = scopeOf(viewer, 'crm.view', req.params.companyId) === 'team'
		          && viewer.team(req.params.companyId).has(ownerUserId);
		        if (!inTeam) requireCompanyRule(req, req.params.companyId, 'CRM_ALL_READ');
		      }
		      // Every figure counts only what the person may see (authz/visible.ts).
		      res.json(store.getCrmDashboardSummary(req.params.companyId, ownerUserId, viewer));
		    }),
		  );

	  app.get(
    '/companies/:companyId/crm-performance',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const fromRaw = (req.query.from as string | undefined) || undefined;
      const toRaw = (req.query.to as string | undefined) || undefined;
      const from = fromRaw ? new Date(fromRaw) : undefined;
      const to = toRaw ? new Date(toRaw) : undefined;
      if (from && Number.isNaN(from.getTime())) throw new HttpError(400, 'Invalid `from` date');
      if (to && Number.isNaN(to.getTime())) throw new HttpError(400, 'Invalid `to` date');
      const results = store.getCompanyPerformance(req.params.companyId, { from, to });
      res.json(results);
    }),
  );

	  app.get(
		    '/companies/:companyId/opportunities',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      res.json(store.listOpportunities(req.params.companyId, viewerOf(req)));
		    }),
		  );

	  app.post(
	    '/companies/:companyId/opportunities',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const body = asRecord(req.body, 'body');
		      const managesAll = allowsRule(req, req.params.companyId, 'CRM_ALL_WRITE');
		      const opportunity = withActor(req, () =>
		        store.createOpportunity({
	          companyId: req.params.companyId,
	          contactId: requiredString(body.contactId, 'contactId'),
		          ownerUserId: !managesAll ? req.user!.id : body.ownerUserId !== undefined ? optionalString(body.ownerUserId) : req.user!.id,
		          ownerName: !managesAll ? req.user!.name : body.ownerName !== undefined ? optionalString(body.ownerName) : req.user!.name,
	          title: requiredString(body.title, 'title', { min: 2 }),
	          serviceType: requiredString(body.serviceType, 'serviceType', { min: 2 }),
	          stage: body.stage !== undefined ? enumValue(body.stage, 'stage', opportunityStages) : 'New',
	          expectedRevenue: optionalNumber(body.expectedRevenue) ?? 0,
	          probability: optionalNumber(body.probability) ?? 0,
	          expectedCloseDate: body.expectedCloseDate ? new Date(optionalDateInput(body.expectedCloseDate)!) : undefined,
	          notes: optionalString(body.notes),
	        }),
	      );
	      res.status(201).json(opportunity);
	    }),
	  );

		  app.patch(
		    '/opportunities/:id/stage',
	    authMiddleware,
	    handler((req, res) => {
	      const existing = store.getOpportunityById(req.params.id);
	      if (!existing) throw new HttpError(404, 'Opportunity not found.');
	      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
	      if (!managesAll && existing.ownerUserId !== req.user!.id) {
	        throw new HttpError(403, 'You can only update your own opportunities.');
	      }
	      const body = asRecord(req.body, 'body');
	      const newStage = enumValue(body.stage, 'stage', opportunityStages);
	      const updated = withActor(req, () => store.updateOpportunityStage(req.params.id, newStage));
	      if (!updated) throw new HttpError(404, 'Opportunity not found.');
	      if (newStage === 'Won') {
	        store.calculateCommissionsForOpportunity(req.params.id);
	        autoConvertContactToClient(existing.contactId, existing.companyId);
	      }
		      res.json(updated);
		    }),
		  );

		  app.put(
		    '/opportunities/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getOpportunityById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Opportunity not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
		      if (!managesAll && existing.ownerUserId !== req.user!.id) {
		        throw new HttpError(403, 'You can only edit your own opportunities.');
		      }
		      const body = asRecord(req.body, 'body');
		      const updated = withActor(req, () =>
		        store.updateOpportunity(req.params.id, {
		          contactId: body.contactId !== undefined ? requiredString(body.contactId, 'contactId') : undefined,
		          ownerUserId: !managesAll ? existing.ownerUserId : body.ownerUserId !== undefined ? optionalString(body.ownerUserId) : undefined,
		          ownerName: !managesAll ? existing.ownerName : body.ownerName !== undefined ? optionalString(body.ownerName) : undefined,
		          title: body.title !== undefined ? requiredString(body.title, 'title', { min: 2 }) : undefined,
		          serviceType: body.serviceType !== undefined ? requiredString(body.serviceType, 'serviceType', { min: 2 }) : undefined,
		          expectedRevenue: body.expectedRevenue !== undefined ? optionalNumber(body.expectedRevenue) ?? 0 : undefined,
		          probability: body.probability !== undefined ? optionalNumber(body.probability) ?? 0 : undefined,
		          // An explicit empty value clears the field; leaving it out keeps it.
		          expectedCloseDate:
		            body.expectedCloseDate === undefined
		              ? undefined
		              : body.expectedCloseDate ? new Date(optionalDateInput(body.expectedCloseDate)!) : (null as any),
		          notes: body.notes === undefined ? undefined : (optionalString(body.notes) ?? (null as any)),
		        }),
		      );
		      if (!updated) throw new HttpError(404, 'Opportunity not found.');
		      // A stage change goes through the stage move, so an edit closes the
		      // deal, schedules its follow-up and pays commissions exactly as it does.
		      const newStage = body.stage !== undefined ? enumValue(body.stage, 'stage', opportunityStages) : undefined;
		      if (newStage && newStage !== existing.stage) {
		        const moved = withActor(req, () => store.updateOpportunityStage(updated.id, newStage));
		        if (newStage === 'Won') {
		          store.calculateCommissionsForOpportunity(updated.id);
		          autoConvertContactToClient(updated.contactId, updated.companyId);
		        }
		        res.json(moved ?? updated);
		        return;
		      }
		      res.json(updated);
		    }),
		  );

		  app.delete(
		    '/opportunities/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getOpportunityById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Opportunity not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
		      // ?permanent=1 removes it for good (refused while other records depend on it); otherwise it is archived.
		      const permanent = req.query.permanent === '1' || req.query.permanent === 'true';
		      if (!managesAll && existing.ownerUserId !== req.user!.id) {
		        throw new HttpError(403, permanent ? 'You can only delete your own opportunities.' : 'You can only archive your own opportunities.');
		      }
		      if (permanent) {
		        try {
		          withActor(req, () => store.deleteOpportunity(req.params.id));
		        } catch (error) {
		          if (error instanceof OpportunityInUseError) {
		            throw new HttpError(409, error.message, {
		              dependents: Object.fromEntries(error.dependents.map((d) => [d.key, d.count])),
		            });
		          }
		          throw error;
		        }
		        res.status(204).end();
		        return;
		      }
		      const updated = withActor(req, () => store.updateOpportunity(req.params.id, { stage: 'Cancelled' }));
		      if (!updated) throw new HttpError(404, 'Opportunity not found.');
		      res.status(204).end();
		    }),
		  );

		  // ─── CRM: Proposals / Quotes ────────────────────────────────────────────

		  app.get(
		    '/companies/:companyId/proposals',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      // A proposal is seen with its opportunity (authz/visible.ts).
		      res.json(store.listCrmProposals(req.params.companyId, viewerOf(req)));
		    }),
		  );

		  app.post(
		    '/companies/:companyId/proposals',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const body = asRecord(req.body, 'body');
		      const opportunity = store.getOpportunityById(requiredString(body.opportunityId, 'opportunityId'));
		      if (!opportunity || opportunity.companyId !== req.params.companyId) {
		        throw new HttpError(400, 'Opportunity must belong to the selected company.');
		      }
		      const managesAll = allowsRule(req, req.params.companyId, 'CRM_ALL_WRITE');
		      if (!managesAll && opportunity.ownerUserId !== req.user!.id) {
		        throw new HttpError(403, 'You can only create proposals for your own opportunities.');
		      }
		      const proposal = withActor(req, () =>
		        store.createCrmProposal({
		          companyId: req.params.companyId,
		          opportunityId: opportunity.id,
		          title: requiredString(body.title, 'title', { min: 2 }),
		          status: body.status !== undefined ? enumValue(body.status, 'status', proposalStatuses) : 'Draft',
		          issueDate: body.issueDate ? new Date(optionalDateInput(body.issueDate)!) : new Date(),
		          validUntil: body.validUntil ? new Date(optionalDateInput(body.validUntil)!) : undefined,
		          items: parseProposalItems(body.items),
		          notes: optionalString(body.notes),
		        }),
		      );
		      res.status(201).json(proposal);
		    }),
		  );

		  app.patch(
		    '/proposals/:id/status',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCrmProposalById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Proposal not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
		      if (!managesAll) {
		        const opportunity = store.getOpportunityById(existing.opportunityId);
		        if (opportunity?.ownerUserId !== req.user!.id) {
		          throw new HttpError(403, 'You can only update your own proposals.');
		        }
		      }
		      const body = asRecord(req.body, 'body');
		      const updated = withActor(req, () =>
		        store.updateCrmProposalStatus(req.params.id, enumValue(body.status, 'status', proposalStatuses)),
		      );
		      if (!updated) throw new HttpError(404, 'Proposal not found.');
		      res.json(updated);
		    }),
		  );

		  app.put(
		    '/proposals/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCrmProposalById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Proposal not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
		      if (!managesAll) {
		        const opportunity = store.getOpportunityById(existing.opportunityId);
		        if (opportunity?.ownerUserId !== req.user!.id) {
		          throw new HttpError(403, 'You can only edit your own proposals.');
		        }
		      }
		      const body = asRecord(req.body, 'body');
		      // A sent proposal is what the client saw (and may have accepted in the portal):
		      // its title, dates and prices are fixed. Notes can still change; status moves through /status.
		      if (existing.status !== 'Draft') {
		        const fixed = ['title', 'items', 'issueDate', 'validUntil'].filter((k) => body[k] !== undefined);
		        if (fixed.length) {
		          throw new HttpError(409, `A ${existing.status.toLowerCase()} proposal cannot change ${fixed.join(', ')}. Create a new proposal instead.`);
		        }
		      }
		      const updated = withActor(req, () =>
		        store.updateCrmProposal(req.params.id, {
		          title: body.title !== undefined ? requiredString(body.title, 'title', { min: 2 }) : undefined,
		          status: body.status !== undefined ? enumValue(body.status, 'status', proposalStatuses) : undefined,
		          issueDate: body.issueDate !== undefined && body.issueDate ? new Date(optionalDateInput(body.issueDate)!) : undefined,
		          // Absent: unchanged. Emptied: removed.
		          validUntil: body.validUntil === undefined ? undefined : body.validUntil ? new Date(optionalDateInput(body.validUntil)!) : null,
		          items: body.items !== undefined ? parseProposalItems(body.items) : undefined,
		          notes: body.notes !== undefined ? optionalString(body.notes) : undefined,
		        }),
		      );
		      if (!updated) throw new HttpError(404, 'Proposal not found.');
		      res.json(updated);
		    }),
		  );

		  app.delete(
		    '/proposals/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCrmProposalById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Proposal not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
		      if (!managesAll) {
		        const opportunity = store.getOpportunityById(existing.opportunityId);
		        if (opportunity?.ownerUserId !== req.user!.id) {
		          throw new HttpError(403, 'You can only archive your own proposals.');
		        }
		      }
		      if (!store.deleteCrmProposal(req.params.id)) throw new HttpError(404, 'Proposal not found.');
		      res.status(204).end();
		    }),
		  );

		  // ─── CRM: Campaigns ─────────────────────────────────────────────────────

		  app.get(
		    '/companies/:companyId/campaigns',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const includeArchived = req.query.includeArchived === 'true';
		      res.json(store.listCrmCampaigns(req.params.companyId, includeArchived, viewerOf(req)));
		    }),
		  );

		  app.get(
		    '/companies/:companyId/campaigns/health',
		    authMiddleware,
		    handler((req, res) => {
		      // Money per campaign: same people as the campaign invoice button.
		      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
		      const campaigns = store.listCrmCampaigns(req.params.companyId, req.query.includeArchived === 'true', viewerOf(req));
		      res.json(store.campaignHealth(campaigns));
		    }),
		  );

		  app.post(
		    '/companies/:companyId/campaigns',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const body = asRecord(req.body, 'body');
		      const contactId = optionalString(body.contactId);
		      if (contactId) {
		        const contact = store.getContactById(contactId);
		        if (!contact || !store.sameContactBook(contact.companyId, req.params.companyId)) throw new HttpError(400, 'Contact must belong to the selected company.');
		      }
		      const managesAll = allowsRule(req, req.params.companyId, 'CAMPAIGNS_ALL_WRITE');
		      const campaign = withActor(req, () =>
		        store.createCrmCampaign({
		          companyId: req.params.companyId,
		          proposalId: optionalString(body.proposalId),
		          opportunityId: optionalString(body.opportunityId),
		          contactId,
		          projectId: optionalString(body.projectId),
		          name: requiredString(body.name, 'name', { min: 2 }),
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignStatuses) : 'Planned',
		          startDate: body.startDate ? new Date(optionalDateInput(body.startDate)!) : undefined,
		          endDate: body.endDate ? new Date(optionalDateInput(body.endDate)!) : undefined,
		          budget: optionalNumber(body.budget),
		          clientDiscount: optionalNumber(body.clientDiscount),
		          ownerUserId: !managesAll ? req.user!.id : optionalString(body.ownerUserId) ?? req.user!.id,
		          ownerName: !managesAll ? req.user!.name : optionalString(body.ownerName) ?? req.user!.name,
		          visibility: body.visibility !== undefined ? enumValue(body.visibility, 'visibility', ['Public', 'Private'] as ProjectVisibility[]) : 'Public',
		          notes: optionalString(body.notes),
		        }),
		      );
		      // Auto-assign 'Client' role to the contact when linked to a campaign
		      if (contactId) {
		        store.addContactRole(contactId, req.params.companyId, 'Client', 'Manual', { keepVisibility: true });
		      }
		      res.status(201).json(campaign);
		    }),
		  );

		  app.put(
		    '/campaigns/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCrmCampaignById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Campaign not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const managesAll = allowsRule(req, existing.companyId, 'CAMPAIGNS_ALL_WRITE');
		      if (!managesAll && existing.ownerUserId !== req.user!.id) {
		        throw new HttpError(403, 'You can only edit your own campaigns.');
		      }
		      const body = asRecord(req.body, 'body');
		      let updated;
		      try {
		      updated = withActor(req, () =>
		        store.updateCrmCampaign(req.params.id, {
		          proposalId: body.proposalId !== undefined ? optionalString(body.proposalId) : undefined,
		          opportunityId: body.opportunityId !== undefined ? optionalString(body.opportunityId) : undefined,
		          contactId: body.contactId !== undefined ? optionalString(body.contactId) : undefined,
		          projectId: body.projectId !== undefined ? optionalString(body.projectId) : undefined,
		          name: body.name !== undefined ? requiredString(body.name, 'name', { min: 2 }) : undefined,
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignStatuses) : undefined,
		          startDate: body.startDate !== undefined && body.startDate ? new Date(optionalDateInput(body.startDate)!) : undefined,
		          endDate: body.endDate !== undefined && body.endDate ? new Date(optionalDateInput(body.endDate)!) : undefined,
		          budget: body.budget !== undefined ? optionalNumber(body.budget) : undefined,
		          // null or empty removes the discount.
		          clientDiscount: body.clientDiscount !== undefined ? (optionalNumber(body.clientDiscount) ?? 0) : undefined,
		          ownerUserId: !managesAll ? existing.ownerUserId : body.ownerUserId !== undefined ? optionalString(body.ownerUserId) : undefined,
		          ownerName: !managesAll ? existing.ownerName : body.ownerName !== undefined ? optionalString(body.ownerName) : undefined,
		          visibility: body.visibility !== undefined ? enumValue(body.visibility, 'visibility', ['Public', 'Private'] as ProjectVisibility[]) : undefined,
		          notes: body.notes !== undefined ? optionalString(body.notes) : undefined,
		          // Emptied: removed.
		          proposalNotes: body.proposalNotes !== undefined ? (optionalString(body.proposalNotes) ?? '').slice(0, 5000) : undefined,
		        }),
		      );
		      } catch (error) {
		        if (error instanceof HttpError) throw error;
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update the campaign.');
		      }
		      if (!updated) throw new HttpError(404, 'Campaign not found.');
		      res.json(updated);
		    }),
		  );

		  // The client's answer on the offer: won, not won (with a reason), or reopen.
		  app.post(
		    '/campaigns/:id/outcome',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCrmCampaignById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Campaign not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      if (!allowsRule(req, existing.companyId, 'CAMPAIGNS_ALL_WRITE') && existing.ownerUserId !== req.user!.id) {
		        throw new HttpError(403, 'You can only edit your own campaigns.');
		      }
		      const body = asRecord(req.body, 'body');
		      const outcome = enumValue(body.outcome, 'outcome', ['won', 'lost', 'reopen'] as const);
		      const reason = body.reason !== undefined ? optionalString(body.reason) : undefined;
		      try {
		        res.json(withActor(req, () => store.setCampaignOutcome(existing.id, outcome, reason)));
		      } catch (error) {
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not save the outcome.');
		      }
		    }),
		  );

		  app.delete(
		    '/campaigns/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCrmCampaignById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Campaign not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
		      if (!store.deleteCrmCampaign(req.params.id)) throw new HttpError(404, 'Campaign not found.');
		      res.status(204).end();
		    }),
		  );

		  app.post(
		    '/companies/:companyId/campaigns/:campaignId/generate-invoice',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
		      const campaign = store.getCrmCampaignById(req.params.campaignId);
		      if (!campaign || campaign.companyId !== req.params.companyId) {
		        throw new HttpError(404, 'Campaign not found.');
		      }
		      if (campaign.invoiceId) {
		        const existing = store.getInvoiceById(campaign.invoiceId);
		        if (existing) { res.json(existing); return; }
		      }
		      try {
		        const invoice = withActor(req, () =>
		          store.generateCampaignInvoice(req.params.companyId, campaign.id),
		        );
		        res.status(201).json(invoice);
		      } catch (error) {
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not generate the campaign invoice.');
		      }
		    }),
		  );

		  app.post(
		    '/companies/:companyId/campaigns/:campaignId/sync-invoice',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
		      const campaign = store.getCrmCampaignById(req.params.campaignId);
		      if (!campaign || campaign.companyId !== req.params.companyId) {
		        throw new HttpError(404, 'Campaign not found.');
		      }
		      const confirm = optionalBoolean(asRecord(req.body, 'body').confirm) ?? false;
		      try {
		        const result = withActor(req, () =>
		          store.syncCampaignInvoice(req.params.companyId, req.params.campaignId, confirm),
		        );
		        res.json(result);
		      } catch (error) {
		        if (error instanceof HttpError) throw error;
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not sync the campaign invoice.');
		      }
		    }),
		  );

		  app.put(
		    '/companies/:companyId/campaigns/:campaignId/invoice-lock',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
		      const locked = optionalBoolean(asRecord(req.body, 'body').locked);
		      if (locked === undefined) throw new HttpError(400, 'locked is required.');
		      res.json(withActor(req, () => store.setCampaignInvoiceLock(req.params.companyId, req.params.campaignId, locked)));
		    }),
		  );

		  app.post(
		    '/companies/:companyId/campaigns/:campaignId/generate-vendor-bills',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const campaign = store.getCrmCampaignById(req.params.campaignId);
		      if (!campaign || campaign.companyId !== req.params.companyId) {
		        throw new HttpError(404, 'Campaign not found.');
		      }
		      const deliverableId = optionalString(asRecord(req.body ?? {}, 'body').deliverableId);
		      if (deliverableId) {
		        const d = store.getCampaignDeliverableById(deliverableId);
		        if (!d || d.campaignId !== campaign.id) throw new HttpError(404, 'Deliverable not found.');
		      }
		      let bills;
		      try {
		        bills = withActor(req, () =>
		          store.generateCampaignVendorBills(req.params.companyId, req.params.campaignId, deliverableId),
		        );
		      } catch (error) {
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not generate vendor bills.');
		      }
		      res.status(201).json(bills);
		    }),
		  );

		  const requireCampaignAccess = (req: AuthedRequest, campaignId: string, action: string) => {
		    const campaign = store.getCrmCampaignById(campaignId);
		    if (!campaign) throw new HttpError(404, 'Campaign not found.');
		    requireCompanyRoles(req, campaign.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		    // Reading a campaign's parts follows the list (authz/visible.ts);
		    // changing them needs CAMPAIGNS_ALL_WRITE for someone else's.
		    const allowed = action === 'view'
		      ? canSee(req, 'campaigns', campaign.companyId, campaign.id)
		      : allowsRule(req, campaign.companyId, 'CAMPAIGNS_ALL_WRITE') || campaign.ownerUserId === req.user!.id;
		    if (!allowed) {
		      throw new HttpError(403, `You can only ${action} your own campaigns.`);
		    }
		    return campaign;
		  };

		  // Influencer agreements: one per person on the campaign, kept in line with it on every read.
		  app.get(
		    '/campaigns/:id/agreements',
		    authMiddleware,
		    handler((req, res) => {
		      requireCampaignAccess(req, req.params.id, 'view');
		      // The phone is for sending; the agreement itself never carries it.
		      res.json(syncCampaignAgreements(store, req.params.id).map((a) => ({ ...a, phone: store.getContactById(a.contactId)?.phone })));
		    }),
		  );

		  const agreementOr404 = (id: string) => {
		    const agreement = store.agreements.get(id);
		    if (!agreement) throw new HttpError(404, 'Agreement not found.');
		    return agreement;
		  };

		  app.put(
		    '/campaign-agreements/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const agreement = agreementOr404(req.params.id);
		      requireCompanyRoles(req, agreement.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      requireCampaignAccess(req, agreement.campaignId, 'edit');
		      if (agreement.status !== 'draft') throw new HttpError(409, 'This agreement was sent. Put it back to draft to change it.');
		      const body = asRecord(req.body, 'body');
		      // Empty text in a language goes back to the company's terms for that language.
		      const text = (v: unknown) => (v == null ? '' : String(v).slice(0, 20000));
		      const terms = text(body.terms);
		      const termsEn = text(body.termsEn);
		      store.agreements.clearTerms(agreement.id);
		      store.agreements.update(agreement.id, { terms: terms.trim() ? terms : undefined, termsEn: termsEn.trim() ? termsEn : undefined });
		      res.json(agreementView(store, store.agreements.get(agreement.id)!));
		    }),
		  );

		  app.post(
		    '/campaign-agreements/:id/status',
		    authMiddleware,
		    handler((req, res) => {
		      const agreement = agreementOr404(req.params.id);
		      requireCompanyRoles(req, agreement.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      requireCampaignAccess(req, agreement.campaignId, 'edit');
		      const body = asRecord(req.body, 'body');
		      const status = enumValue(body.status, 'status', ['draft', 'sent', 'accepted', 'declined'] as const);
		      const view = withActor(req, () => setAgreementStatus(store, agreement.id, status, {
		        name: optionalString(body.name), reason: optionalString(body.reason),
		      }));
		      res.json(view);
		    }),
		  );

		  app.get(
		    '/companies/:companyId/agreement-terms',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      res.json(store.agreements.defaultTerms(req.params.companyId));
		    }),
		  );

		  app.put(
		    '/companies/:companyId/agreement-terms',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      const body = asRecord(req.body, 'body');
		      const text = (v: unknown) => (v == null ? undefined : String(v).slice(0, 20000));
		      store.agreements.setDefaultTerms(req.params.companyId, { terms: text(body.terms), termsEn: text(body.termsEn) });
		      res.json(store.agreements.defaultTerms(req.params.companyId));
		    }),
		  );

		  app.get(
		    '/campaigns/:id/deliverables',
		    authMiddleware,
		    handler((req, res) => {
		      requireCampaignAccess(req, req.params.id, 'view');
		      res.json(store.listCampaignDeliverables(req.params.id));
		    }),
		  );

		  app.post(
		    '/campaigns/:id/deliverables',
		    authMiddleware,
		    handler((req, res) => {
		      const campaign = requireCampaignAccess(req, req.params.id, 'edit');
		      const body = asRecord(req.body, 'body');
		      const createFulfillment = body.fulfillment !== undefined ? enumValue(body.fulfillment, 'fulfillment', campaignFulfillments) : undefined;
		      if (createFulfillment === 'External' && !optionalString(body.vendorContactId)) {
		        throw new HttpError(400, 'An external deliverable needs a vendor contact.');
		      }
		      const deliverable = withActor(req, () =>
		        store.createCampaignDeliverable({
		          companyId: campaign.companyId,
		          campaignId: campaign.id,
		          contactId: optionalString(body.contactId),
		          vendorContactId: optionalString(body.vendorContactId),
		          assignedUserId: optionalString(body.assignedUserId),
		          assignedUserName: optionalString(body.assignedUserName),
		          title: requiredString(body.title, 'title', { min: 2 }),
		          platform: optionalString(body.platform),
		          dueDate: body.dueDate ? new Date(optionalDateInput(body.dueDate)!) : undefined,
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignDeliverableStatuses) : 'Planned',
		          contentUrl: optionalString(body.contentUrl),
		          publishedAt: body.publishedAt ? new Date(optionalDateInput(body.publishedAt)!) : undefined,
		          notes: optionalString(body.notes),
		          price: optionalNumber(body.price),
		          cost: optionalNumber(body.cost),
		          fulfillment: body.fulfillment !== undefined ? enumValue(body.fulfillment, 'fulfillment', campaignFulfillments) : undefined,
		          replacesName: optionalString(body.replacesName),
		          discount: optionalNumber(body.discount),
		          discountType: body.discountType === 'percent' ? 'percent' : body.discountType === 'amount' ? 'amount' : undefined,
		          noCost: body.noCost === true,
		          shootDate: body.shootDate ? new Date(optionalDateInput(body.shootDate)!) : undefined,
		          shootPlace: optionalString(body.shootPlace)?.slice(0, 300),
		        }),
		      );
		      res.status(201).json(deliverable);
		    }),
		  );

		  app.put(
		    '/campaign-deliverables/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCampaignDeliverableById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Deliverable not found.');
		      requireCampaignAccess(req, existing.campaignId, 'edit');
		      const body = asRecord(req.body, 'body');
		      const updateFulfillment = body.fulfillment !== undefined ? enumValue(body.fulfillment, 'fulfillment', campaignFulfillments) : undefined;
		      const effectiveFulfillment = updateFulfillment ?? existing.fulfillment ?? 'Internal';
		      const effectiveVendor = body.vendorContactId !== undefined ? optionalString(body.vendorContactId) : existing.vendorContactId;
		      if (effectiveFulfillment === 'External' && !effectiveVendor) {
		        throw new HttpError(400, 'An external deliverable needs a vendor contact.');
		      }
		      let updated;
		      try {
		      updated = withActor(req, () =>
		        store.updateCampaignDeliverable(req.params.id, {
		          contactId: body.contactId !== undefined ? optionalString(body.contactId) : undefined,
		          vendorContactId: body.vendorContactId !== undefined ? optionalString(body.vendorContactId) : undefined,
		          assignedUserId: body.assignedUserId !== undefined ? optionalString(body.assignedUserId) : undefined,
		          assignedUserName: body.assignedUserName !== undefined ? optionalString(body.assignedUserName) : undefined,
		          title: body.title !== undefined ? requiredString(body.title, 'title', { min: 2 }) : undefined,
		          platform: body.platform !== undefined ? optionalString(body.platform) : undefined,
		          dueDate: body.dueDate !== undefined && body.dueDate ? new Date(optionalDateInput(body.dueDate)!) : undefined,
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignDeliverableStatuses) : undefined,
		          // Emptied: removed (the schedule clears a link or a note).
		          contentUrl: body.contentUrl !== undefined ? optionalString(body.contentUrl) ?? '' : undefined,
		          publishedAt: body.publishedAt !== undefined && body.publishedAt ? new Date(optionalDateInput(body.publishedAt)!) : undefined,
		          notes: body.notes !== undefined ? optionalString(body.notes) ?? '' : undefined,
		          noCost: body.noCost !== undefined ? body.noCost === true : undefined,
		          shootDate: body.shootDate === undefined ? undefined : body.shootDate ? new Date(optionalDateInput(body.shootDate)!) : (null as unknown as Date),
		          shootPlace: body.shootPlace !== undefined ? (optionalString(body.shootPlace) ?? '').slice(0, 300) : undefined,
		          price: body.price !== undefined ? optionalNumber(body.price) : undefined,
		          cost: body.cost !== undefined ? optionalNumber(body.cost) : undefined,
		          fulfillment: body.fulfillment !== undefined ? enumValue(body.fulfillment, 'fulfillment', campaignFulfillments) : undefined,
		          replacesName: body.replacesName !== undefined ? optionalString(body.replacesName) ?? '' : undefined,
		          // null or 0 removes it.
		          discount: body.discount !== undefined ? (optionalNumber(body.discount) ?? 0) : undefined,
		          discountType: body.discountType === 'percent' ? 'percent' : body.discountType === 'amount' ? 'amount' : undefined,
		        }),
		      );
		      } catch (error) {
		        if (error instanceof HttpError) throw error;
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update deliverable.');
		      }
		      if (!updated) throw new HttpError(404, 'Deliverable not found.');
		      res.json(updated);
		    }),
		  );

		  app.delete(
		    '/campaign-deliverables/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCampaignDeliverableById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Deliverable not found.');
		      requireCampaignAccess(req, existing.campaignId, 'edit');
		      let deleted: boolean;
		      try {
		        deleted = store.deleteCampaignDeliverable(req.params.id);
		      } catch (error) {
		        throw new HttpError(409, error instanceof Error ? error.message : 'Could not delete deliverable.');
		      }
		      if (!deleted) throw new HttpError(404, 'Deliverable not found.');
		      res.status(204).end();
		    }),
		  );

		  app.get(
		    '/campaigns/:id/assignments',
		    authMiddleware,
		    handler((req, res) => {
		      requireCampaignAccess(req, req.params.id, 'view');
		      res.json(store.listCampaignAssignments(req.params.id));
		    }),
		  );

		  app.post(
		    '/campaigns/:id/assignments',
		    authMiddleware,
		    handler((req, res) => {
		      const campaign = requireCampaignAccess(req, req.params.id, 'edit');
		      const body = asRecord(req.body, 'body');
		      const assignment = withActor(req, () =>
		        store.createCampaignAssignment({
		          companyId: campaign.companyId,
		          campaignId: campaign.id,
		          contactId: requiredString(body.contactId, 'contactId'),
		          role: enumValue(body.role, 'role', contactRoles),
		          agreedRate: optionalNumber(body.agreedRate),
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignAssignmentStatuses) : 'Planned',
		          notes: optionalString(body.notes),
		        }),
		      );
		      // Auto-assign the assignment role to the contact's roles
		      store.addContactRole(assignment.contactId, campaign.companyId, assignment.role, 'Manual', { keepVisibility: true });
		      res.status(201).json(assignment);
		    }),
		  );

		  app.put(
		    '/campaign-assignments/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCampaignAssignmentById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Assignment not found.');
		      requireCampaignAccess(req, existing.campaignId, 'edit');
		      const body = asRecord(req.body, 'body');
		      const updated = withActor(req, () =>
		        store.updateCampaignAssignment(req.params.id, {
		          role: body.role !== undefined ? enumValue(body.role, 'role', contactRoles) : undefined,
		          agreedRate: body.agreedRate !== undefined ? optionalNumber(body.agreedRate) : undefined,
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignAssignmentStatuses) : undefined,
		          notes: body.notes !== undefined ? optionalString(body.notes) : undefined,
		        }),
		      );
		      if (!updated) throw new HttpError(404, 'Assignment not found.');
		      res.json(updated);
		    }),
		  );

		  app.delete(
		    '/campaign-assignments/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCampaignAssignmentById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Assignment not found.');
		      requireCampaignAccess(req, existing.campaignId, 'edit');
		      if (!store.deleteCampaignAssignment(req.params.id)) throw new HttpError(404, 'Assignment not found.');
		      res.status(204).end();
		    }),
		  );

		  app.get(
		    '/campaigns/:id/expenses',
		    authMiddleware,
		    handler((req, res) => {
		      requireCampaignAccess(req, req.params.id, 'view');
		      res.json(store.listCampaignExpenses(req.params.id));
		    }),
		  );

		  app.post(
		    '/campaigns/:id/expenses',
		    authMiddleware,
		    handler((req, res) => {
		      const campaign = requireCampaignAccess(req, req.params.id, 'edit');
		      const body = asRecord(req.body, 'body');
		      const expense = withActor(req, () =>
		        store.createCampaignExpense({
		          companyId: campaign.companyId,
		          campaignId: campaign.id,
		          contactId: optionalString(body.contactId),
		          vendorRequestId: optionalString(body.vendorRequestId),
		          description: requiredString(body.description, 'description', { min: 2 }),
		          amount: optionalNumber(body.amount) ?? 0,
		          expenseDate: body.expenseDate ? new Date(optionalDateInput(body.expenseDate)!) : undefined,
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignExpenseStatuses) : 'Draft',
		          billable: optionalBoolean(body.billable) ?? false,
		          notes: optionalString(body.notes),
		        }),
		      );
		      res.status(201).json(expense);
		    }),
		  );

		  app.put(
		    '/campaign-expenses/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCampaignExpenseById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Campaign expense not found.');
		      requireCampaignAccess(req, existing.campaignId, 'edit');
		      const body = asRecord(req.body, 'body');
		      const updated = withActor(req, () =>
		        store.updateCampaignExpense(req.params.id, {
		          contactId: body.contactId !== undefined ? optionalString(body.contactId) : undefined,
		          vendorRequestId: body.vendorRequestId !== undefined ? optionalString(body.vendorRequestId) : undefined,
		          description: body.description !== undefined ? requiredString(body.description, 'description', { min: 2 }) : undefined,
		          amount: body.amount !== undefined ? optionalNumber(body.amount) ?? 0 : undefined,
		          expenseDate: body.expenseDate !== undefined && body.expenseDate ? new Date(optionalDateInput(body.expenseDate)!) : undefined,
		          status: body.status !== undefined ? enumValue(body.status, 'status', campaignExpenseStatuses) : undefined,
		          billable: body.billable !== undefined ? optionalBoolean(body.billable) ?? false : undefined,
		          notes: body.notes !== undefined ? optionalString(body.notes) : undefined,
		        }),
		      );
		      if (!updated) throw new HttpError(404, 'Campaign expense not found.');
		      res.json(updated);
		    }),
		  );

		  app.delete(
		    '/campaign-expenses/:id',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCampaignExpenseById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Campaign expense not found.');
		      requireCampaignAccess(req, existing.campaignId, 'edit');
		      if (!store.deleteCampaignExpense(req.params.id)) throw new HttpError(404, 'Campaign expense not found.');
		      res.status(204).end();
		    }),
		  );

		  // ─── CRM: Vendor / Influencer Requests ───────────────────────────────────

	  app.get(
	    '/companies/:companyId/vendor-requests',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      res.json(store.listVendorRequests(req.params.companyId, viewerOf(req)));
		    }),
		  );

	  app.post(
	    '/companies/:companyId/vendor-requests',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const body = asRecord(req.body, 'body');
	      const request = withActor(req, () =>
	        store.createVendorRequest({
	          companyId: req.params.companyId,
		          contactId: optionalString(body.contactId),
		          name: requiredString(body.name, 'name', { min: 2 }),
		          role: enumValue(body.role, 'role', contactRoles),
		          requestType: optionalString(body.requestType),
		          platform: optionalString(body.platform),
		          handle: optionalString(body.handle),
		          details: optionalString(body.details),
		          dueDate: body.dueDate ? new Date(optionalDateInput(body.dueDate)!) : undefined,
		          cost: optionalNumber(body.cost),
		          status: body.status !== undefined ? enumValue(body.status, 'status', vendorRequestStatuses) : 'New',
	          notes: optionalString(body.notes),
	        }),
	      );
	      res.status(201).json(request);
	    }),
	  );

	  app.patch(
	    '/vendor-requests/:id/status',
	    authMiddleware,
	    handler((req, res) => {
	      const existing = store
	        .listCompanies()
	        .flatMap((company) => store.listVendorRequests(company.id))
	        .find((request) => request.id === req.params.id);
	      if (!existing) throw new HttpError(404, 'Vendor request not found.');
	      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
	      const body = asRecord(req.body, 'body');
	      const updated = withActor(req, () =>
	        store.reviewVendorRequest(
	          req.params.id,
	          enumValue(body.status, 'status', vendorRequestStatuses),
	          optionalString(body.notes),
	        ),
	      );
	      if (!updated) throw new HttpError(404, 'Vendor request not found.');
	      res.json(updated);
	    }),
	  );

	  app.put(
	    '/vendor-requests/:id',
	    authMiddleware,
	    handler((req, res) => {
	      const existing = store.getVendorRequestById(req.params.id);
	      if (!existing) throw new HttpError(404, 'Vendor request not found.');
	      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
	      if (!managesAll && existing.requestedByUserId !== req.user!.id) {
	        throw new HttpError(403, 'You can only edit your own vendor requests.');
	      }
	      const body = asRecord(req.body, 'body');
	      const updated = withActor(req, () =>
	        store.updateVendorRequest(req.params.id, {
	          contactId: body.contactId !== undefined ? optionalString(body.contactId) : undefined,
	          name: body.name !== undefined ? requiredString(body.name, 'name', { min: 2 }) : undefined,
	          role: body.role !== undefined ? enumValue(body.role, 'role', contactRoles) : undefined,
	          requestType: body.requestType !== undefined ? optionalString(body.requestType) : undefined,
	          platform: body.platform !== undefined ? optionalString(body.platform) : undefined,
	          handle: body.handle !== undefined ? optionalString(body.handle) : undefined,
	          details: body.details !== undefined ? optionalString(body.details) : undefined,
	          dueDate: body.dueDate !== undefined && body.dueDate ? new Date(optionalDateInput(body.dueDate)!) : undefined,
	          cost: body.cost !== undefined ? optionalNumber(body.cost) : undefined,
	          status:
	            body.status !== undefined && managesAll
	              ? enumValue(body.status, 'status', vendorRequestStatuses)
	              : undefined,
	          notes: body.notes !== undefined ? optionalString(body.notes) : undefined,
	        }),
	      );
	      if (!updated) throw new HttpError(404, 'Vendor request not found.');
	      res.json(updated);
	    }),
	  );

	  app.delete(
	    '/vendor-requests/:id',
	    authMiddleware,
	    handler((req, res) => {
	      const existing = store.getVendorRequestById(req.params.id);
	      if (!existing) throw new HttpError(404, 'Vendor request not found.');
	      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const managesAll = allowsRule(req, existing.companyId, 'CRM_ALL_WRITE');
	      if (!managesAll && existing.requestedByUserId !== req.user!.id) {
	        throw new HttpError(403, 'You can only archive your own vendor requests.');
	      }
	      if (!store.deleteVendorRequest(req.params.id)) throw new HttpError(404, 'Vendor request not found.');
	      res.status(204).end();
	    }),
	  );

	  // ─── Contributions (commission attribution) ──────────────────────────────

	  // List contributions for a single source (e.g. opportunity, project, task, invoice).
	  // sourceType + sourceId are required so a manager can audit/edit who shares
	  // the commission on that specific entity.
	  app.get(
	    '/companies/:companyId/contributions',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
	      const sourceType = optionalString(req.query.sourceType) as
	        | import('./types').ContributionSourceType
	        | undefined;
	      const sourceId = optionalString(req.query.sourceId);
	      const userId = optionalString(req.query.userId);
	      res.json(store.listContributions(req.params.companyId, { sourceType, sourceId, userId }));
	    }),
	  );

	  // Add or update a contributor on a source.
	  app.post(
	    '/companies/:companyId/contributions',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
	      const body = asRecord(req.body, 'body');
	      const sourceTypeValue = enumValue(body.sourceType, 'sourceType', [
	        'opportunity',
	        'project',
	        'task',
	        'invoice',
	      ] as const);
	      const roleValue = enumValue(body.role, 'role', [
	        'Sales',
	        'Account Manager',
	        'Project Lead',
	        'Contributor',
	        'Other',
	      ] as const);
	      try {
	        const created = store.setContribution({
	          companyId: req.params.companyId,
	          userId: requiredString(body.userId, 'userId'),
	          userName: optionalString(body.userName) || undefined,
	          sourceType: sourceTypeValue,
	          sourceId: requiredString(body.sourceId, 'sourceId'),
	          role: roleValue,
	          roleNote: optionalString(body.roleNote) || undefined,
	          weightPercent: optionalNumber(body.weightPercent) ?? 100,
	          notes: optionalString(body.notes) || undefined,
	        });
	        res.status(201).json(created);
	      } catch (error) {
	        throw new HttpError(400, error instanceof Error ? error.message : 'Could not save contribution.');
	      }
	    }),
	  );

	  app.delete(
	    '/contributions/:id',
	    authMiddleware,
	    handler((req, res) => {
	      const existing = store.getContributionById(req.params.id);
	      if (!existing) throw new HttpError(404, 'Contribution not found.');
	      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
	      const removed = store.deleteContribution(req.params.id);
	      res.json({ success: removed });
	    }),
	  );

	  // ─── CRM: Commissions ────────────────────────────────────────────────────

	  app.get(
	    '/companies/:companyId/commission-rules',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      res.json(store.listCommissionRules(req.params.companyId));
		    }),
		  );

	  app.post(
	    '/companies/:companyId/commission-rules',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
	      const body = asRecord(req.body, 'body');
	      const rule = store.createCommissionRule({
	        companyId: req.params.companyId,
	        userId: optionalString(body.userId) || undefined,
	        role:
	          body.role !== undefined && body.role !== null && body.role !== ''
	            ? (enumValue(body.role, 'role', [
	                'Sales',
	                'Account Manager',
	                'Project Lead',
	                'Contributor',
	                'Other',
	              ] as const) as import('./types').ContributionRole)
	            : undefined,
	        serviceType:
	          body.serviceType !== undefined && body.serviceType !== null && body.serviceType !== ''
	            ? requiredString(body.serviceType, 'serviceType', { min: 2 })
	            : undefined,
	        basis: enumValue(body.basis, 'basis', commissionBases),
	        rateType: enumValue(body.rateType, 'rateType', commissionRateTypes),
	        rate: optionalNumber(body.rate) ?? 0,
	        fixedAmount: optionalNumber(body.fixedAmount),
	        priority: optionalNumber(body.priority) ?? 0,
	        isActive: optionalBoolean(body.isActive) ?? true,
	        notes: optionalString(body.notes) || undefined,
	      });
	      // Recompute open commissions so the rate change surfaces immediately
	      try { store.recomputeCommissionsForCompany(rule.companyId); } catch {}
	      res.status(201).json(rule);
	    }),
	  );

	  app.put(
	    '/commission-rules/:id',
	    authMiddleware,
	    handler((req, res) => {
	      const existing = (store as any).db
	        .prepare('SELECT companyId FROM commission_rules WHERE id = ?')
	        .get(req.params.id) as { companyId?: string } | undefined;
	      if (!existing?.companyId) throw new HttpError(404, 'Rule not found.');
	      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Accountant']);
	      const body = asRecord(req.body, 'body');
	      const updates: Record<string, unknown> = {};
	      if (body.userId !== undefined) updates.userId = optionalString(body.userId) || undefined;
	      if (body.role !== undefined) {
	        updates.role =
	          body.role === null || body.role === ''
	            ? undefined
	            : (enumValue(body.role, 'role', [
	                'Sales',
	                'Account Manager',
	                'Project Lead',
	                'Contributor',
	                'Other',
	              ] as const) as import('./types').ContributionRole);
	      }
	      if (body.serviceType !== undefined) {
	        updates.serviceType =
	          body.serviceType === null || body.serviceType === ''
	            ? undefined
	            : String(body.serviceType);
	      }
	      if (body.basis !== undefined) updates.basis = enumValue(body.basis, 'basis', commissionBases);
	      if (body.rateType !== undefined) updates.rateType = enumValue(body.rateType, 'rateType', commissionRateTypes);
	      if (body.rate !== undefined) updates.rate = optionalNumber(body.rate) ?? 0;
	      if (body.fixedAmount !== undefined) updates.fixedAmount = optionalNumber(body.fixedAmount);
	      if (body.priority !== undefined) updates.priority = optionalNumber(body.priority) ?? 0;
	      if (body.isActive !== undefined) updates.isActive = Boolean(body.isActive);
	      if (body.notes !== undefined) updates.notes = optionalString(body.notes) || undefined;
	      const result = store.updateCommissionRule(req.params.id, updates as any);
	      if (!result) throw new HttpError(404, 'Rule not found.');
	      try { store.recomputeCommissionsForCompany(existing.companyId); } catch {}
	      res.json(result);
	    }),
	  );

	  app.delete(
	    '/commission-rules/:id',
	    authMiddleware,
	    handler((req, res) => {
	      const existing = (store as any).db
	        .prepare('SELECT companyId FROM commission_rules WHERE id = ?')
	        .get(req.params.id) as { companyId?: string } | undefined;
	      if (!existing?.companyId) throw new HttpError(404, 'Rule not found.');
	      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Accountant']);
	      const removed = store.deleteCommissionRule(req.params.id);
	      try { store.recomputeCommissionsForCompany(existing.companyId); } catch {}
	      res.json({ success: removed });
	    }),
	  );

	  app.post(
	    '/companies/:companyId/commissions/recompute',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
	      const touched = store.recomputeCommissionsForCompany(req.params.companyId);
	      res.json({ recomputed: touched });
	    }),
	  );

		  app.get(
		    '/companies/:companyId/commissions',
		    authMiddleware,
		    handler((req, res) => {
		      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Employee', 'Accountant']);
		      res.json(store.listCommissions(req.params.companyId, viewerOf(req)));
		    }),
		  );

		  // Legacy endpoint (kept for back-compat). Delegates to the explicit
		  // approve/pay/void endpoints below which post journal entries.
		  app.patch(
		    '/commissions/:id/status',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCommissionById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Commission not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Accountant']);
		      const body = asRecord(req.body, 'body');
		      const target = enumValue(body.status, 'status', commissionStatuses);
		      let updated;
		      try {
		        updated = withActor(req, () => {
		          if (target === 'Approved') return store.approveCommission(req.params.id);
		          if (target === 'Paid')     return store.payCommission(req.params.id);
		          return store.updateCommissionStatus(req.params.id, target);
		        });
		      } catch (error) {
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update commission.');
		      }
		      if (!updated) throw new HttpError(404, 'Commission not found.');
		      res.json(updated);
		    }),
		  );

		  app.post(
		    '/commissions/:id/approve',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCommissionById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Commission not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Accountant']);
		      try {
		        const updated = withActor(req, () => store.approveCommission(req.params.id));
		        if (!updated) throw new HttpError(404, 'Commission not found.');
		        res.json(updated);
		      } catch (error) {
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not approve commission.');
		      }
		    }),
		  );

		  app.post(
		    '/commissions/:id/pay',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCommissionById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Commission not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Accountant']);
		      try {
		        const updated = withActor(req, () => store.payCommission(req.params.id));
		        if (!updated) throw new HttpError(404, 'Commission not found.');
		        res.json(updated);
		      } catch (error) {
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not pay commission.');
		      }
		    }),
		  );

		  app.post(
		    '/commissions/:id/void',
		    authMiddleware,
		    handler((req, res) => {
		      const existing = store.getCommissionById(req.params.id);
		      if (!existing) throw new HttpError(404, 'Commission not found.');
		      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager', 'Accountant']);
		      const body = asRecord(req.body ?? {}, 'body');
		      try {
		        const updated = withActor(req, () =>
		          store.voidCommission(req.params.id, optionalString(body.reason) || undefined),
		        );
		        if (!updated) throw new HttpError(404, 'Commission not found.');
		        res.json(updated);
		      } catch (error) {
		        throw new HttpError(400, error instanceof Error ? error.message : 'Could not void commission.');
		      }
		    }),
		  );

		  app.post(
	    '/opportunities/:id/commissions/recalculate',
	    authMiddleware,
	    handler((req, res) => {
	      const opportunity = store.getOpportunityById(req.params.id);
	      if (!opportunity) throw new HttpError(404, 'Opportunity not found.');
	      requireCompanyRoles(req, opportunity.companyId, ['Admin', 'Manager', 'Accountant']);
	      res.json(store.calculateCommissionsForOpportunity(req.params.id));
	    }),
	  );

	  // ─── Clients ─────────────────────────────────────────────────────────────

  app.get(
    '/companies/:companyId/clients',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      // What each client could owe now, for the credit limit beside it.
      // The credit limit is the client_terms field (authz/mask.ts).
      res.json(store.listClients(req.params.companyId).map((c) => maskFor(req, req.params.companyId, 'client', { ...c, creditExposure: store.clientCreditExposure(c.id, req.params.companyId) })));
    }),
  );

	  app.post(
	    '/clients',
	    authMiddleware,
	    handler((req, res) => {
	      const body = asRecord(req.body, 'body');
	      const companyId = requiredString(body.companyId, 'companyId');
	      requireCompanyRoles(req, companyId, companyManagementRoles);
	      requireFieldEdits(req, companyId, 'client', body, 'create');
	      const client = withActor(req, () =>
	        store.createClient({
	          companyId,
	          name: requiredString(nameOf(body), 'name', { min: 2 }),
	          ...parseNameSides(body),
	          email: requiredString(body.email, 'email', { min: 3 }),
	          address: requiredString(body.address, 'address', { min: 5 }),
	          contactName: optionalString(body.contactName),
	          phone: optionalString(body.phone),
	          vatNumber: optionalString(body.vatNumber),
	          creditLimit: optionalNumber(body.creditLimit),
	          creditNumber: optionalString(body.creditNumber),
	          paymentMethod: optionalString(body.paymentMethod),
	          status: body.status !== undefined ? enumValue(body.status, 'status', clientStatuses) : 'Active',
	          notes: optionalString(body.notes),
	        }),
	      );
	      res.status(201).json(maskFor(req, companyId, 'client', client));
	    }),
	  );

  app.put(
    '/clients/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getClientById(req.params.id);
	      if (!existing) throw new HttpError(404, 'Client not found.');
	      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
	      const body = asRecord(req.body, 'body');
	      requireFieldEdits(req, existing.companyId, 'client', body, existing);
	      const updated = withActor(req, () =>
	        store.updateClient(req.params.id, {
          name: body.name !== undefined ? requiredString(body.name, 'name', { min: 2 }) : undefined,
          ...parseNameSides(body),
          email: body.email !== undefined ? requiredString(body.email, 'email', { min: 3 }) : undefined,
          address: body.address !== undefined ? requiredString(body.address, 'address', { min: 5 }) : undefined,
          contactName: body.contactName !== undefined ? optionalString(body.contactName) : undefined,
          phone: body.phone !== undefined ? optionalString(body.phone) : undefined,
          vatNumber: body.vatNumber !== undefined ? optionalString(body.vatNumber) : undefined,
          creditLimit: body.creditLimit !== undefined ? optionalNumber(body.creditLimit) : undefined,
          creditNumber: body.creditNumber !== undefined ? optionalString(body.creditNumber) : undefined,
          paymentMethod: body.paymentMethod !== undefined ? optionalString(body.paymentMethod) : undefined,
          status: body.status !== undefined ? enumValue(body.status, 'status', clientStatuses) : undefined,
          notes: body.notes !== undefined ? optionalString(body.notes) : undefined,
        }),
	      );
	      if (!updated) throw new HttpError(404, 'Client not found.');
	      const contactRow = (store as any).db
	        .prepare(`SELECT id FROM contacts WHERE clientId = ? OR id = ? LIMIT 1`)
	        .get(req.params.id, req.params.id) as any;
	      let linkedSkipped: Array<{ companyId: string; companyName: string }> = [];
	      if (contactRow) {
	        const contact = store.updateContact(contactRow.id, {
	          name: updated.name,
	          email: updated.email,
	          address: updated.address,
	          contactPerson: updated.contactName,
	          phone: updated.phone,
	          taxNumber: updated.vatNumber,
	          notes: updated.notes,
	        });
	        // Shared fields follow to the same client in other group companies the editor may edit.
	        const asContact: Record<string, string> = { contactName: 'contactPerson', vatNumber: 'taxNumber' };
	        linkedSkipped = followLinks(routeContext, req, 'contact', contact, Object.keys(body).map((k) => asContact[k] ?? k));
	      }
	      res.json({ ...maskFor(req, existing.companyId, 'client', updated), linkedSkipped });
	    }),
	  );

  app.get(
    '/companies/:companyId/activity-events',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const entityType = req.query.entityType
        ? enumValue(req.query.entityType, 'entityType', activityEntityTypes)
        : undefined;
      const entityId = optionalString(req.query.entityId);
      const actorUserId = optionalString(req.query.actorUserId);
      const limit = req.query.limit ? Number(req.query.limit) : 25;
      if (!Number.isFinite(limit) || limit <= 0) {
        throw new HttpError(400, 'limit must be a positive number.');
      }
      res.json(
        // Events about records of scoped areas the person may not see are left out (in SQL, before the limit).
        store.listActivityEvents(req.params.companyId, {
          entityType,
          entityId,
          actorUserId,
          limit,
          viewer: viewerOf(req),
        }).map((event) => maskEvent(req, event)),
      );
    }),
  );

  app.get(
    '/companies/:companyId/records/:entityType/:entityId/attachments',
    authMiddleware,
    handler((req, res) => {
      const entityType = enumValue(
        req.params.entityType,
        'entityType',
        recordEntityTypes,
      ) as RecordEntityType;
      requireRecordSupportAccess(req, req.params.companyId, entityType, req.params.entityId, undefined, { guest: true });
      res.json(store.listRecordAttachments(req.params.companyId, entityType, req.params.entityId).filter((a) => !library.hidden(req, attachmentRef(a))));
    }),
  );

  /** The file in an upload body: its bytes (base64, optionally a full data: URL), name, paper details and folder. */
  const uploadedFile = (body: Record<string, unknown>, companyId: string, entityType: RecordEntityType, entityId: string) => {
    const sizeBytes = optionalNumber(body.sizeBytes);
    if (sizeBytes !== undefined && sizeBytes < 0) {
      throw new HttpError(400, 'sizeBytes must not be negative.');
    }

    // Accept the file bytes as base64 (optionally a full data: URL). The bytes
    // are stored so the attachment can actually be viewed and downloaded later.
    let content: Buffer | undefined;
    const rawContent = optionalString(body.contentBase64);
    if (rawContent) {
      const base64 = rawContent.includes(',') ? rawContent.slice(rawContent.indexOf(',') + 1) : rawContent;
      try {
        content = Buffer.from(base64, 'base64');
      } catch {
        throw new HttpError(400, 'contentBase64 is not valid base64 data.');
      }
      if (content.length === 0) {
        throw new HttpError(400, 'contentBase64 decoded to an empty file.');
      }
      if (content.length > MAX_ATTACHMENT_BYTES) {
        throw new HttpError(413, `Attachment exceeds the ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB limit.`);
      }
    }

    const sent = parsePaper(body);
    assertPaper(entityType, sent);
    // Company papers are a register's papers: the umbrella group has none.
    if (sent.paperType && store.isUmbrellaCompany(companyId)) throw new HttpError(400, UMBRELLA_REFUSAL);
    const paper = withoutType(sent);
    return {
      companyId,
      entityType,
      entityId,
      paperType: paper.paperType ?? undefined,
      paperNumber: paper.paperNumber ?? undefined,
      issuedOn: paper.issuedOn ?? undefined,
      expiresOn: paper.expiresOn ?? undefined,
      fileName: requiredString(body.fileName, 'fileName', { min: 1 }),
      url: optionalString(body.url),
      mimeType: optionalString(body.mimeType),
      sizeBytes,
      note: optionalString(body.note),
      folder: libraryFolder(body.folder) ?? undefined,
      content,
    };
  };
  routeContext.uploadedFile = uploadedFile;

  app.post(
    '/companies/:companyId/records/:entityType/:entityId/attachments',
    authMiddleware,
    handler((req, res) => {
      const entityType = enumValue(
        req.params.entityType,
        'entityType',
        recordEntityTypes,
      ) as RecordEntityType;
      requireRecordSupportAccess(req, req.params.companyId, entityType, req.params.entityId);
      const input = uploadedFile(asRecord(req.body, 'body'), req.params.companyId, entityType, req.params.entityId);
      // A company file lands in a section: one with its own list takes files only from people who may add there.
      if (entityType === 'company') library.requireSection(req, req.params.companyId, autoSection(entityType, input.paperType));
      const attachment = withActor(req, () => store.createRecordAttachment(input));
      // Its text is read in the background, for library search and the assistant.
      void documentText.enqueue('attachment', attachment.id);
      res.status(201).json(attachment);
    }),
  );

  // The text read out of an attachment (stage 4 of the documents hub): what the
  // assistant reads. Same access as downloading the file.
  app.get(
    '/record-attachments/:id/text',
    authMiddleware,
    handler(async (req, res) => {
      const attachment = store.getRecordAttachmentById(req.params.id);
      if (!attachment) throw new HttpError(404, 'Attachment not found.');
      if (!library.open(req, attachmentRef(attachment), 'view', 'read')) {
        requirePermission(req, attachment.companyId, 'documents.view');
        requireRecordSupportAccess(req, attachment.companyId, attachment.entityType, attachment.entityId, 'documents.view');
      }
      const stored = documentText.get('attachment', attachment.id) ?? await documentText.indexAttachment(attachment.id);
      res.json(textPage(attachment.id, attachment.fileName, stored, req.query));
    }),
  );

  app.get(
    '/record-attachments/:id/content',
    authMiddleware,
    handler((req, res) => {
      const attachment = store.getRecordAttachmentById(req.params.id);
      if (!attachment) throw new HttpError(404, 'Attachment not found.');
      // Whoever can see a task or project opens its files (as the library lists them); any other record's files need documents.view.
      if (!library.open(req, attachmentRef(attachment), 'view', req.query.download !== undefined ? 'download' : 'open')) {
        requireRecordSupportAccess(req, attachment.companyId, attachment.entityType, attachment.entityId, 'documents.view', { guest: true });
      }
      const file = store.getRecordAttachmentContent(req.params.id);
      if (!file) throw new HttpError(404, 'This attachment has no stored file to download.');
      const disposition = req.query.download !== undefined ? 'attachment' : 'inline';
      const safeName = file.fileName.replace(/[^a-zA-Z0-9._ -]+/g, '_') || 'attachment';
      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
      res.setHeader('Content-Length', String(file.content.length));
      res.send(file.content);
    }),
  );

  app.get(
    '/companies/:companyId/records/:entityType/:entityId/timeline',
    authMiddleware,
    handler((req, res) => {
      const entityType = enumValue(
        req.params.entityType,
        'entityType',
        recordEntityTypes,
      ) as RecordEntityType;
      requireRecordSupportAccess(req, req.params.companyId, entityType, req.params.entityId);
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      if (!Number.isFinite(limit) || limit <= 0) {
        throw new HttpError(400, 'limit must be a positive number.');
      }
      res.json(store.getRecordTimeline(req.params.companyId, entityType, req.params.entityId, limit)
        .filter((item) => !item.attachment || !library.hidden(req, attachmentRef(item.attachment))));
    }),
  );

  // Documents → Library: rename a file or move it to a folder.
  app.patch(
    '/record-attachments/:id',
    authMiddleware,
    handler((req, res) => {
      const attachment = store.getRecordAttachmentById(req.params.id);
      if (!attachment) throw new HttpError(404, 'Attachment not found.');
      if (!library.open(req, attachmentRef(attachment), 'edit', 'edit')) {
        requireRecordSupportAccess(req, attachment.companyId, attachment.entityType, attachment.entityId, 'documents.edit');
        requireCompanyRoles(req, attachment.companyId, companyManagementRoles, 'documents.edit');
      }
      const body = asRecord(req.body, 'body');
      const paper = parsePaper(body);
      const whole = { paperType: attachment.paperType, paperNumber: attachment.paperNumber, issuedOn: attachment.issuedOn, expiresOn: attachment.expiresOn, ...paper } as PaperDetails;
      assertPaper(attachment.entityType, whole);
      const updates: { fileName?: string; folder?: string | null } & PaperDetails = whole.paperType ? { ...paper } : withoutType(whole);
      // Becoming a company paper (or no longer being one) moves the file to another section.
      const before = autoSection(attachment.entityType, attachment.paperType);
      const after = autoSection(attachment.entityType, whole.paperType ?? undefined);
      if (!attachment.sectionId && !attachment.isPrivate && after !== before) library.requireSection(req, attachment.companyId, after);
      if (body.fileName !== undefined) updates.fileName = requiredString(body.fileName, 'fileName', { min: 1 }).slice(0, 200);
      if (body.folder !== undefined) updates.folder = libraryFolder(body.folder);
      res.json(withActor(req, () => store.updateRecordAttachment(req.params.id, updates)));
    }),
  );

  app.delete(
    '/record-attachments/:id',
    authMiddleware,
    handler((req, res) => {
      const attachment = store.getRecordAttachmentById(req.params.id);
      if (!attachment) throw new HttpError(404, 'Attachment not found.');
      if (!library.open(req, attachmentRef(attachment), 'manage', 'delete')) requireCompanyRoles(req, attachment.companyId, companyManagementRoles, 'documents.delete');
      store.deleteRecordAttachment(req.params.id);
      documentText.remove('attachment', req.params.id);
      res.status(204).end();
    }),
  );

  app.get(
    '/companies/:companyId/suppliers',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listSuppliers(req.params.companyId));
    }),
  );

	  app.post(
	    '/companies/:companyId/suppliers',
	    authMiddleware,
	    handler((req, res) => {
	      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
	      const body = asRecord(req.body, 'body');
	      const supplier = withActor(req, () =>
	        store.createSupplier({
	          companyId: req.params.companyId,
	          name: requiredString(body.name, 'name', { min: 2 }),
	          contactName: optionalString(body.contactName),
	          email: optionalString(body.email),
	          phone: optionalString(body.phone),
	          paymentTermsDays: optionalNumber(body.paymentTermsDays),
	          notes: optionalString(body.notes),
	          isActive: optionalBoolean(body.isActive) ?? true,
	        }),
	      );
	      res.status(201).json(supplier);
	    }),
	  );

  registerWarehouseRoutes(app, routeContext);

  registerManufacturingRoutes(app, routeContext);

  // ─── Cycle counts ─────────────────────────────────────────────────────────
  const loadStockCount = (req: AuthedRequest) => {
    const count = store.getStockCountById(req.params.id);
    if (!count) throw new HttpError(404, 'Stock count not found.');
    requireCompanyRoles(req, count.companyId, companyManagementRoles);
    return count;
  };
  app.get('/companies/:companyId/stock-counts', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.listStockCounts(req.params.companyId));
  }));
  app.post('/companies/:companyId/stock-counts', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    try {
      const count = withActor(req, () =>
        store.createStockCount(req.params.companyId, { location: optionalString(body.location), notes: optionalString(body.notes) }),
      );
      res.status(201).json(count);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not open stock count.');
    }
  }));
  app.get('/stock-counts/:id', authMiddleware, handler((req, res) => {
    res.json(loadStockCount(req));
  }));
  app.put('/stock-counts/:id', authMiddleware, handler((req, res) => {
    loadStockCount(req);
    const body = asRecord(req.body, 'body');
    if (!Array.isArray(body.counts)) throw new HttpError(400, 'counts must be an array.');
    const counts = body.counts.map((raw) => {
      const line = asRecord(raw, 'count');
      const countedQty = line.countedQty === null ? null : requiredNumber(line.countedQty, 'countedQty');
      return { lineId: requiredString(line.lineId, 'lineId'), countedQty };
    });
    try {
      res.json(store.updateStockCountLines(req.params.id, counts));
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not update count.');
    }
  }));
  app.post('/stock-counts/:id/post', authMiddleware, handler((req, res) => {
    loadStockCount(req);
    try {
      res.json(withActor(req, () => store.postStockCount(req.params.id)));
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not post count.');
    }
  }));
  app.delete('/stock-counts/:id', authMiddleware, handler((req, res) => {
    loadStockCount(req);
    try {
      store.deleteStockCount(req.params.id);
      res.status(204).end();
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not delete count.');
    }
  }));

  app.get(
    '/companies/:companyId/inventory-items',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const archived = req.query.archived === 'include' || req.query.archived === 'only' ? req.query.archived : 'exclude';
      // Cost is the cost_prices field (authz/mask.ts).
      res.json(store.listInventoryItems(req.params.companyId, archived).map((item) => maskFor(req, item.companyId, 'item', item)));
    }),
  );

  app.get(
    '/companies/:companyId/inventory-items/export',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const items = store.listInventoryItems(req.params.companyId);
      const showCost = seesField(req, req.params.companyId, 'cost_prices');
      const csv = toCsv(
        ['sku', 'name', 'category', 'unit', 'onHand', 'reorderPoint', ...(showCost ? ['unitCost'] : []), 'salePrice', 'barcode', 'location'],
        items.map((i) => [
          i.sku, i.name, i.category, i.unit, i.onHand, i.reorderPoint, ...(showCost ? [i.unitCost] : []),
          i.salePrice ?? '', i.barcode ?? '', i.location ?? '',
        ]),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="inventory-items.csv"');
      res.send(csv);
    }),
  );

  app.post(
    '/companies/:companyId/inventory-items/import',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const body = asRecord(req.body, 'body');
      const rows = Array.isArray(body.rows) ? body.rows : [];
      // A cost in any row is a write of the cost_prices field.
      for (const r of rows) {
        if (r && typeof r === 'object') requireFieldEdits(req, req.params.companyId, 'item', { unitCost: (r as Record<string, unknown>).unitCost }, 'create');
      }
      let created = 0;
      const errors: Array<{ row: number; error: string }> = [];
      rows.forEach((raw, index) => {
        try {
          const row = asRecord(raw, `rows[${index}]`);
          const onHand = row.onHand !== undefined ? requiredNumber(row.onHand, 'onHand') : 0;
          const csvLocation = optionalString(row.location);
          // Opening stock lands in a managed warehouse (keeps the enforce rule consistent).
          const location = onHand > 0 ? store.resolveStockLocation(req.params.companyId, csvLocation) : csvLocation;
          withActor(req, () =>
            store.createInventoryItem({
              companyId: req.params.companyId,
              name: requiredString(row.name, 'name', { min: 1 }),
              category: requiredString(row.category, 'category', { min: 1 }),
              unit: optionalString(row.unit) || 'pcs',
              barcode: optionalString(row.barcode),
              vatApplicable: true,
              tracksInventory: true,
              onHand,
              reorderPoint: row.reorderPoint !== undefined ? requiredNumber(row.reorderPoint, 'reorderPoint') : 0,
              unitCost: row.unitCost !== undefined ? requiredNumber(row.unitCost, 'unitCost') : 0,
              salePrice: optionalNumber(row.salePrice),
              location,
            } as any),
          );
          created += 1;
        } catch (error) {
          errors.push({ row: index + 1, error: error instanceof Error ? error.message : 'Invalid row' });
        }
      });
      res.json({ created, failed: errors.length, errors: errors.slice(0, 50) });
    }),
  );

  app.post(
    '/companies/:companyId/inventory-items',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const body = asRecord(req.body, 'body');
      // Validate required shape before business rules so missing-field errors win.
      const name = requiredString(nameOf(body), 'name', { min: 2 });
      const category = requiredString(body.category, 'category', { min: 2 });
      const unit = requiredString(body.unit, 'unit', { min: 1 });
      const preferredSupplierId = optionalString(body.preferredSupplierId);
      ensureSupplierBelongsToCompany(preferredSupplierId, req.params.companyId);
      requireFieldEdits(req, req.params.companyId, 'item', body, 'create');
      const itemLocation = optionalString(body.location);
      const openingQty = requiredNumber(body.onHand ?? 0, 'onHand');
      const tracks = optionalBoolean(body.tracksInventory) ?? true;
      // A location, when given, must be a warehouse; opening stock needs one.
      if (itemLocation) {
        ensureActiveWarehouse(req.params.companyId, itemLocation, 'location');
      } else if (tracks && openingQty > 0) {
        throw new HttpError(400, 'Select a warehouse for the opening stock.');
      }
      let item;
      try {
        item = withActor(req, () =>
          store.createInventoryItem({
            companyId: req.params.companyId,
            name,
            ...parseNameSides(body),
            category,
            unit,
            barcode: optionalString(body.barcode),
            vatApplicable: optionalBoolean(body.vatApplicable) ?? true,
            tracksInventory: tracks,
            requiresQc: optionalBoolean(body.requiresQc) ?? false,
            onHand: openingQty,
            reorderPoint: requiredNumber(body.reorderPoint ?? 0, 'reorderPoint'),
            unitCost: requiredNumber(body.unitCost ?? 0, 'unitCost'),
            salePrice: optionalNumber(body.salePrice),
            preferredVendor: optionalString(body.preferredVendor),
            preferredSupplierId,
            location: itemLocation,
            customFields: optionalCustomFields(body.customFields),
          }),
        );
      } catch (error: any) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error?.message || 'Could not create inventory item.');
      }
      res.status(201).json(maskFor(req, req.params.companyId, 'item', item));
    }),
  );

  app.get(
    '/companies/:companyId/stock-movements',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const inventoryItemId =
        req.query.inventoryItemId !== undefined
          ? requiredString(req.query.inventoryItemId, 'inventoryItemId')
          : undefined;
      if (inventoryItemId) {
        const item = store.getInventoryItemById(inventoryItemId);
        if (!item || item.companyId !== req.params.companyId) {
          throw new HttpError(404, 'Inventory item not found.');
        }
      }
      res.json(store.listStockMovements(req.params.companyId, inventoryItemId).map((m) => maskFor(req, req.params.companyId, 'stock_movement', m)));
    }),
  );

  app.get(
    '/companies/:companyId/inventory-location-balances',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const inventoryItemId =
        req.query.inventoryItemId !== undefined
          ? requiredString(req.query.inventoryItemId, 'inventoryItemId')
          : undefined;
      if (inventoryItemId) {
        const item = store.getInventoryItemById(inventoryItemId);
        if (!item || item.companyId !== req.params.companyId) {
          throw new HttpError(404, 'Inventory item not found.');
        }
      }
      res.json(store.listInventoryLocationBalances(req.params.companyId, inventoryItemId));
    }),
  );

  app.get(
    '/companies/:companyId/inventory-lots',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const inventoryItemId =
        req.query.inventoryItemId !== undefined
          ? requiredString(req.query.inventoryItemId, 'inventoryItemId')
          : undefined;
      if (inventoryItemId) {
        const item = store.getInventoryItemById(inventoryItemId);
        if (!item || item.companyId !== req.params.companyId) {
          throw new HttpError(404, 'Inventory item not found.');
        }
      }
      res.json(store.listInventoryLots(req.params.companyId, inventoryItemId).map((lot) => maskFor(req, req.params.companyId, 'lot', lot)));
    }),
  );

  app.get(
    '/companies/:companyId/inventory-lots/expiring',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const days =
        req.query.days !== undefined ? requiredNumber(req.query.days, 'days') : 30;
      res.json(store.listExpiringLots(req.params.companyId, days).map((lot) => maskFor(req, req.params.companyId, 'lot', lot)));
    }),
  );

  app.post(
    '/companies/:companyId/inventory-items/:itemId/lots',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const item = store.getInventoryItemById(req.params.itemId);
      if (!item || item.companyId !== req.params.companyId) {
        throw new HttpError(404, 'Inventory item not found.');
      }
      if (!item.tracksInventory) {
        throw new HttpError(400, 'This item is not tracked in inventory.');
      }
      if (item.archivedAt) {
        throw new HttpError(400, `${item.name} is archived. Restore it before moving its stock.`);
      }
      const body = asRecord(req.body, 'body');
      const lotLocation = optionalString(body.location) || item.location || 'Unassigned';
      ensureActiveWarehouse(req.params.companyId, lotLocation, 'location');
      const supplierId = optionalString(body.supplierId);
      ensureSupplierBelongsToCompany(supplierId, req.params.companyId);
      requireFieldEdits(req, req.params.companyId, 'lot', body, 'create');
      try {
        const lot = withActor(req, () =>
          store.createInventoryLot({
            companyId: req.params.companyId,
            inventoryItemId: req.params.itemId,
            lotNumber: requiredString(body.lotNumber, 'lotNumber'),
            quantity: requiredNumber(body.quantity, 'quantity'),
            location: lotLocation,
            unitCost: optionalNumber(body.unitCost),
            expiryDate: optionalDateInput(body.expiryDate),
            manufactureDate: optionalDateInput(body.manufactureDate),
            supplierId,
            receivedAt: optionalDateInput(body.receivedAt),
            note: optionalString(body.note),
          }),
        );
        res.status(201).json({ lot: maskFor(req, req.params.companyId, 'lot', lot), item: maskFor(req, req.params.companyId, 'item', store.getInventoryItemById(req.params.itemId)) });
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not receive lot.');
      }
    }),
  );

  app.post(
    '/companies/:companyId/inventory-items/:itemId/consume-fefo',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const item = store.getInventoryItemById(req.params.itemId);
      if (!item || item.companyId !== req.params.companyId) {
        throw new HttpError(404, 'Inventory item not found.');
      }
      if (!item.tracksInventory) {
        throw new HttpError(400, 'This item is not tracked in inventory.');
      }
      if (item.archivedAt) {
        throw new HttpError(400, `${item.name} is archived. Restore it before moving its stock.`);
      }
      const body = asRecord(req.body, 'body');
      const consumeLocation = optionalString(body.location);
      if (consumeLocation) {
        ensureActiveWarehouse(req.params.companyId, consumeLocation, 'location');
      }
      try {
        const allocation = withActor(req, () =>
          store.consumeInventoryLotsFEFO(
            req.params.companyId,
            req.params.itemId,
            requiredNumber(body.quantity, 'quantity'),
            { location: consumeLocation, note: optionalString(body.note) },
          ),
        );
        res.status(201).json({ allocation, item: maskFor(req, req.params.companyId, 'item', store.getInventoryItemById(req.params.itemId)) });
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not consume lots.');
      }
    }),
  );

  app.post(
    '/companies/:companyId/inventory-items/:itemId/adjustments',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const item = store.getInventoryItemById(req.params.itemId);
      if (!item || item.companyId !== req.params.companyId) {
        throw new HttpError(404, 'Inventory item not found.');
      }
      if (!item.tracksInventory) {
        throw new HttpError(400, 'This item is not tracked in inventory.');
      }
      if (item.archivedAt) {
        throw new HttpError(400, `${item.name} is archived. Restore it before moving its stock.`);
      }
      const body = asRecord(req.body, 'body');
      const quantityChange = requiredNumber(body.quantityChange, 'quantityChange');
      if (quantityChange === 0) {
        throw new HttpError(400, 'quantityChange must be non-zero.');
      }
      const adjustLocation = optionalString(body.location) || item.location || 'Unassigned';
      ensureActiveWarehouse(req.params.companyId, adjustLocation, 'location');
      let movement;
      try {
        movement = withActor(req, () =>
          store.createInventoryAdjustment(
            req.params.companyId,
            req.params.itemId,
            quantityChange,
            optionalString(body.note),
            adjustLocation,
          ),
        );
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not adjust inventory.');
      }
      res.status(201).json({
        movement: maskFor(req, req.params.companyId, 'stock_movement', movement),
        item: maskFor(req, req.params.companyId, 'item', store.getInventoryItemById(req.params.itemId)),
      });
    }),
  );

  app.post(
    '/companies/:companyId/inventory-items/:itemId/issues',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const item = store.getInventoryItemById(req.params.itemId);
      if (!item || item.companyId !== req.params.companyId) {
        throw new HttpError(404, 'Inventory item not found.');
      }
      if (!item.tracksInventory) {
        throw new HttpError(400, 'This item is not tracked in inventory.');
      }
      if (item.archivedAt) {
        throw new HttpError(400, `${item.name} is archived. Restore it before moving its stock.`);
      }
      const body = asRecord(req.body, 'body');
      const issueLocation = optionalString(body.location) || item.location || 'Unassigned';
      ensureActiveWarehouse(req.params.companyId, issueLocation, 'location');
      try {
        const issue = withActor(req, () =>
          store.createInventoryIssue({
            companyId: req.params.companyId,
            inventoryItemId: req.params.itemId,
            quantity: requiredNumber(body.quantity, 'quantity'),
            location: issueLocation,
            issuedAt: optionalDateInput(body.issuedAt),
            issuedTo: optionalString(body.issuedTo),
            note: optionalString(body.note),
            projectId: optionalString(body.projectId),
            taskId: optionalString(body.taskId),
          }),
        );
        res.status(201).json({
          issue,
          item: maskFor(req, req.params.companyId, 'item', store.getInventoryItemById(req.params.itemId)),
          balances: store.listInventoryLocationBalances(req.params.companyId, req.params.itemId),
        });
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not issue inventory.');
      }
    }),
  );

  app.post(
    '/companies/:companyId/inventory-items/:itemId/transfers',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const item = store.getInventoryItemById(req.params.itemId);
      if (!item || item.companyId !== req.params.companyId) {
        throw new HttpError(404, 'Inventory item not found.');
      }
      if (!item.tracksInventory) {
        throw new HttpError(400, 'This item is not tracked in inventory.');
      }
      if (item.archivedAt) {
        throw new HttpError(400, `${item.name} is archived. Restore it before moving its stock.`);
      }
      const body = asRecord(req.body, 'body');
      const fromLocation = optionalString(body.fromLocation) || item.location || 'Unassigned';
      const toLocation = requiredString(body.toLocation, 'toLocation', { min: 1 });
      ensureActiveWarehouse(req.params.companyId, fromLocation, 'fromLocation');
      ensureActiveWarehouse(req.params.companyId, toLocation, 'toLocation');
      if (fromLocation === toLocation) throw new HttpError(400, 'Source and destination warehouses must differ.');
      try {
        const transfer = withActor(req, () =>
          store.createInventoryTransfer({
            companyId: req.params.companyId,
            inventoryItemId: req.params.itemId,
            quantity: requiredNumber(body.quantity, 'quantity'),
            fromLocation,
            toLocation,
            transferredAt: optionalDateInput(body.transferredAt),
            note: optionalString(body.note),
          }),
        );
        res.status(201).json({
          transfer,
          item: maskFor(req, req.params.companyId, 'item', store.getInventoryItemById(req.params.itemId)),
          balances: store.listInventoryLocationBalances(req.params.companyId, req.params.itemId),
        });
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not transfer inventory.');
      }
    }),
  );

  app.get(
    '/companies/:companyId/purchase-orders',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listPurchaseOrders(req.params.companyId));
    }),
  );

  app.get(
    '/companies/:companyId/purchase-order-payables',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listPurchaseOrderPayables(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/purchase-orders',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const expectedDate = optionalDateInput(body.expectedDate);
      const items = parsePurchaseOrderItems(body.items);
      const contactId = optionalString(body.contactId);
      const supplierId = requiredString(body.supplierId, 'supplierId');
      const supplier = ensureSupplierBelongsToCompany(supplierId, req.params.companyId);
      ensurePurchaseItemsBelongToCompany(items, req.params.companyId);
      const supplierName = supplier?.name;
      if (!supplierName) {
        throw new HttpError(400, 'supplierId must reference a supplier in the same company.');
      }
      const status = enumValue(body.status ?? 'Draft', 'status', purchaseOrderStatuses);
      if (status === 'Partially Received') {
        throw new HttpError(400, 'Purchase orders cannot be created as Partially Received.');
      }
      const order = withActor(req, () =>
        store.createPurchaseOrder({
          companyId: req.params.companyId,
          supplierName,
          supplierId,
          contactId: contactId ?? undefined,
          orderDate: new Date(requiredDateInput(body.orderDate, 'orderDate')),
          expectedDate: expectedDate ? new Date(expectedDate) : undefined,
          status,
          items,
          notes: optionalString(body.notes),
        }),
      );
      res.status(201).json(order);
    }),
  );

  app.put(
    '/purchase-orders/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getPurchaseOrderById(req.params.id);
      if (!existing) throw new HttpError(404, 'Purchase order not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const items = body.items !== undefined ? parsePurchaseOrderItems(body.items) : undefined;
      if (items) ensurePurchaseItemsBelongToCompany(items, existing.companyId);
      let supplierName: string | undefined;
      const supplierId = body.supplierId !== undefined ? requiredString(body.supplierId, 'supplierId') : undefined;
      if (supplierId) {
        supplierName = ensureSupplierBelongsToCompany(supplierId, existing.companyId)?.name;
        if (!supplierName) throw new HttpError(400, 'supplierId must reference a supplier in the same company.');
      }
      const expectedDate = body.expectedDate === null || body.expectedDate === '' ? null : optionalDateInput(body.expectedDate);
      try {
        res.json(withActor(req, () => store.updatePurchaseOrder(existing.id, {
          supplierId,
          supplierName,
          orderDate: body.orderDate !== undefined ? new Date(requiredDateInput(body.orderDate, 'orderDate')) : undefined,
          expectedDate: expectedDate === null ? null : expectedDate ? new Date(expectedDate) : undefined,
          items,
          notes: body.notes !== undefined ? optionalString(body.notes) ?? null : undefined,
        })));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update purchase order.');
      }
    }),
  );

  app.get(
    '/companies/:companyId/purchase-receipts',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const purchaseOrderId = optionalString(req.query.purchaseOrderId);
      if (purchaseOrderId) {
        ensurePurchaseOrderBelongsToCompany(purchaseOrderId, req.params.companyId);
      }
      res.json(store.listPurchaseReceipts(req.params.companyId, purchaseOrderId));
    }),
  );

  app.patch(
    '/purchase-orders/:id/status',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getPurchaseOrderById(req.params.id);
      if (!existing) throw new HttpError(404, 'Purchase order not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const nextStatus = enumValue(body.status, 'status', purchaseOrderStatuses);
      if (nextStatus === 'Partially Received') {
        throw new HttpError(400, 'Use purchase receipts to mark an order as partially received.');
      }
      let order;
      try {
        order = withActor(req, () =>
          store.updatePurchaseOrderStatus(
            req.params.id,
            nextStatus,
          ),
        );
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not update purchase order status.');
      }
      if (!order) throw new HttpError(404, 'Purchase order not found.');
      res.json(order);
    }),
  );

  /**
   * I-2: an approval limit on purchasing.approve holds on the server. v2: an
   * amount above the person's limit is refused, naming the limit; shadow
   * logs the difference; legacy has no limits (templates carry none).
   */
  const requireApprovalLimit = (req: AuthedRequest, companyId: string, amount: number, what: { en: string }) => {
    if (engine === 'legacy' || req.user!.isSuperAdmin) return;
    const key = 'purchasing.approve';
    // Only a limit the person holds is checked here; holding the key at all is the route's (or chain step's) question.
    const allowed = decideAccess(req, companyId, () => true, (eff) => {
      const grant = eff.byCompany.get(companyId)?.grants.get(key);
      return !grant || grant.limit === undefined || can(eff, key, { companyId, amount }).allowed;
    }, () => key, 'limit @ ');
    if (allowed || engine !== 'v2') return;
    const limit = effectiveFor(req).byCompany.get(companyId)?.grants.get(key)?.limit ?? 0;
    const currency = store.getCompanyFinanceSettings(companyId)?.currencyCode || 'USD';
    const fmt = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${currency}`;
    throw new HttpError(
      403,
      `You can approve ${what.en} up to ${fmt(limit)}; this one is ${fmt(amount)}. Ask someone with a higher approval limit.`,
      { code: 'OVER_LIMIT', permission: key, limit, amount, currency },
    );
  };

  app.post(
    '/purchase-orders/:id/approve',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getPurchaseOrderById(req.params.id);
      if (!existing) throw new HttpError(404, 'Purchase order not found.');
      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
      requireApprovalLimit(req, existing.companyId, Number(existing.totalAmount) || 0, { en: 'purchase orders' });
      const approverName = req.user?.name || req.user?.email || 'Approver';
      if (store.approvals.steps('purchase_order', existing.id).length) {
        return res.json(decideDocument(req, 'purchase_order', existing.id, existing.companyId, 'approve'));
      }
      try {
        const order = withActor(req, () => store.approvePurchaseOrder(req.params.id, approverName));
        if (!order) throw new HttpError(404, 'Purchase order not found.');
        res.json(order);
      } catch (error: any) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error?.message || 'Could not approve purchase order.');
      }
    }),
  );

  app.post(
    '/purchase-orders/:id/reject',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getPurchaseOrderById(req.params.id);
      if (!existing) throw new HttpError(404, 'Purchase order not found.');
      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
      const body = asRecord(req.body, 'body');
      const approverName = req.user?.name || req.user?.email || 'Approver';
      if (store.approvals.steps('purchase_order', existing.id).length) {
        return res.json(decideDocument(req, 'purchase_order', existing.id, existing.companyId, 'reject', optionalString(body.reason)));
      }
      try {
        const order = withActor(req, () =>
          store.rejectPurchaseOrder(req.params.id, approverName, optionalString(body.reason)),
        );
        if (!order) throw new HttpError(404, 'Purchase order not found.');
        res.json(order);
      } catch (error: any) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error?.message || 'Could not reject purchase order.');
      }
    }),
  );

  app.post(
    '/purchase-orders/:id/receipts',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getPurchaseOrderById(req.params.id);
      if (!existing) throw new HttpError(404, 'Purchase order not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const receipt = withActor(req, () =>
        store.receivePurchaseOrder(req.params.id, {
          receivedAt: optionalDateInput(body.receivedAt),
          notes: optionalString(body.notes),
          items: parsePurchaseReceiptItems(body.items),
        }),
      );
      res.status(201).json(receipt);
    }),
  );

  registerBudgetRoutes(app, routeContext);

  // ─── VAT compliance ─────────────────────────────────────────────────────────

  const parseVatPeriod = (req: AuthedRequest): { from: Date; to: Date } => {
    const fromRaw = (req.query.from ?? (req.body && (req.body as any).from)) as unknown;
    const toRaw = (req.query.to ?? (req.body && (req.body as any).to)) as unknown;
    const from = optionalDateInput(fromRaw);
    const to = optionalDateInput(toRaw);
    if (!from || !to) throw new HttpError(400, 'from and to dates are required.');
    return { from: new Date(from), to: new Date(to) };
  };

  app.get(
    '/companies/:companyId/vat/preview',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const { from, to } = parseVatPeriod(req);
      res.json(store.computeVatFigures(req.params.companyId, from, to));
    }),
  );

  app.get(
    '/companies/:companyId/vat-returns',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listVatReturns(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/vat-returns',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const { from, to } = parseVatPeriod(req);
      const body = asRecord(req.body, 'body');
      try {
        const filed = withActor(req, () =>
          store.fileVatReturn(req.params.companyId, from, to, optionalString(body.notes)),
        );
        res.status(201).json(filed);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not file VAT return.');
      }
    }),
  );

  app.delete(
    '/vat-returns/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getVatReturnById(req.params.id);
      if (!existing) throw new HttpError(404, 'VAT return not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      store.deleteVatReturn(req.params.id);
      res.status(204).end();
    }),
  );

  app.get(
    '/companies/:companyId/expenses',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listExpenses(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/expenses',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const projectId = optionalString(body.projectId);
      try {
        const expense = withActor(req, () =>
          store.createExpense({
            companyId: req.params.companyId,
            category: requiredString(body.category, 'category', { min: 1 }),
            amount: requiredNumber(body.amount, 'amount'),
            expenseDate: optionalDateInput(body.expenseDate),
            vendor: optionalString(body.vendor),
            description: optionalString(body.description),
            paymentMethod: optionalString(body.paymentMethod),
            reference: optionalString(body.reference),
            projectId,
            attachmentUrl: optionalString(body.attachmentUrl),
          }),
        );
        res.status(201).json(expense);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not record expense.');
      }
    }),
  );

  app.put(
    '/expenses/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getExpenseById(req.params.id);
      if (!existing) throw new HttpError(404, 'Expense not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const has = (k: string) => body[k] !== undefined;
      res.json(withActor(req, () => store.updateExpense(existing.id, {
        category: has('category') ? requiredString(body.category, 'category', { min: 1 }) : undefined,
        amount: has('amount') ? requiredNumber(body.amount, 'amount') : undefined,
        expenseDate: has('expenseDate') ? optionalDateInput(body.expenseDate) : undefined,
        vendor: has('vendor') ? optionalString(body.vendor) ?? '' : undefined,
        description: has('description') ? optionalString(body.description) ?? '' : undefined,
        paymentMethod: has('paymentMethod') ? optionalString(body.paymentMethod) ?? '' : undefined,
        reference: has('reference') ? optionalString(body.reference) ?? '' : undefined,
        projectId: has('projectId') ? optionalString(body.projectId) ?? '' : undefined,
      })));
    }),
  );

  // ─── RFQs (request for quotation) ───────────────────────────────────────────
  const parseRfqItems = (value: unknown) => {
    if (!Array.isArray(value)) throw new HttpError(400, 'items must be an array.');
    return value.map((raw) => {
      const line = asRecord(raw, 'item');
      return {
        description: requiredString(line.description, 'description', { min: 1 }),
        quantity: requiredNumber(line.quantity, 'quantity'),
        unit: optionalString(line.unit),
      };
    });
  };
  const loadRfq = (req: AuthedRequest) => {
    const rfq = store.getRfqById(req.params.id);
    if (!rfq) throw new HttpError(404, 'RFQ not found.');
    requireCompanyRoles(req, rfq.companyId, companyManagementRoles);
    return rfq;
  };
  app.get('/companies/:companyId/rfqs', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.listRfqs(req.params.companyId));
  }));
  app.post('/companies/:companyId/rfqs', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    try {
      const rfq = withActor(req, () => store.createRfq(req.params.companyId, {
        title: requiredString(body.title, 'title', { min: 1 }),
        items: parseRfqItems(body.items),
        notes: optionalString(body.notes),
      }));
      res.status(201).json(rfq);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not create RFQ.');
    }
  }));
  app.get('/rfqs/:id', authMiddleware, handler((req, res) => { res.json(loadRfq(req)); }));
  app.put('/rfqs/:id', authMiddleware, handler((req, res) => {
    loadRfq(req);
    const body = asRecord(req.body, 'body');
    try {
      res.json(store.updateRfq(req.params.id, {
        title: body.title !== undefined ? requiredString(body.title, 'title', { min: 1 }) : undefined,
        items: body.items !== undefined ? parseRfqItems(body.items) : undefined,
        notes: optionalString(body.notes),
        status: body.status !== undefined ? (enumValue(body.status, 'status', ['draft', 'sent', 'awarded', 'closed']) as any) : undefined,
      }));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not update RFQ.');
    }
  }));
  app.post('/rfqs/:id/quotes', authMiddleware, handler((req, res) => {
    loadRfq(req);
    const body = asRecord(req.body, 'body');
    try {
      res.status(201).json(store.addRfqQuote(req.params.id, {
        supplierId: optionalString(body.supplierId),
        supplierName: requiredString(body.supplierName, 'supplierName', { min: 1 }),
        totalAmount: requiredNumber(body.totalAmount, 'totalAmount'),
        leadTimeDays: body.leadTimeDays !== undefined ? requiredNumber(body.leadTimeDays, 'leadTimeDays') : undefined,
        notes: optionalString(body.notes),
      }));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not add quote.');
    }
  }));
  app.delete('/rfqs/:id/quotes/:quoteId', authMiddleware, handler((req, res) => {
    loadRfq(req);
    res.json(store.deleteRfqQuote(req.params.id, req.params.quoteId));
  }));
  app.post('/rfqs/:id/award', authMiddleware, handler((req, res) => {
    loadRfq(req);
    const body = asRecord(req.body, 'body');
    try {
      res.json(withActor(req, () => store.awardRfqQuote(req.params.id, requiredString(body.quoteId, 'quoteId'))));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not award quote.');
    }
  }));
  app.post('/rfqs/:id/purchase-order', authMiddleware, handler((req, res) => {
    const rfq = loadRfq(req);
    const body = asRecord(req.body ?? {}, 'body');
    const unitCosts = body.unitCosts !== undefined
      ? (Array.isArray(body.unitCosts) ? body.unitCosts.map((v, i) => requiredNumber(v, `unitCosts[${i}]`)) : (() => { throw new HttpError(400, 'unitCosts must be a list.'); })())
      : undefined;
    if (unitCosts?.some((v) => v < 0)) throw new HttpError(400, 'Unit costs cannot be negative.');
    const supplierId = optionalString(body.supplierId);
    if (supplierId) ensureSupplierBelongsToCompany(supplierId, rfq.companyId);
    try {
      const { order, created } = withActor(req, () => store.createPurchaseOrderFromRfq(rfq.id, {
        supplierId,
        unitCosts,
        expectedDate: optionalDateInput(body.expectedDate) ? new Date(optionalDateInput(body.expectedDate)!) : undefined,
      }));
      res.status(created ? 201 : 200).json(order);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not create the purchase order.');
    }
  }));
  app.delete('/rfqs/:id', authMiddleware, handler((req, res) => {
    loadRfq(req);
    store.deleteRfq(req.params.id);
    res.status(204).end();
  }));

  app.get(
    '/companies/:companyId/purchase-requisitions',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listPurchaseRequisitions(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/purchase-requisitions',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const preferredSupplierId = optionalString(body.preferredSupplierId);
      ensureSupplierBelongsToCompany(preferredSupplierId, req.params.companyId);
      try {
        const requisition = withActor(req, () =>
          store.createPurchaseRequisition({
            companyId: req.params.companyId,
            department: optionalString(body.department),
            items: parsePurchaseRequisitionItems(body.items),
            neededBy: optionalDateInput(body.neededBy),
            notes: optionalString(body.notes),
            preferredSupplierId,
          }),
        );
        res.status(201).json(requisition);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not create requisition.');
      }
    }),
  );

  const requisitionAction = (
    suffix: string,
    roles: UserRole[],
    run: (id: string, req: AuthedRequest) => unknown,
  ) => {
    app.post(
      `/purchase-requisitions/:id/${suffix}`,
      authMiddleware,
      handler((req, res) => {
        const existing = store.getPurchaseRequisitionById(req.params.id);
        if (!existing) throw new HttpError(404, 'Purchase requisition not found.');
        requireCompanyRoles(req, existing.companyId, roles);
        try {
          const result = withActor(req, () => run(req.params.id, req));
          res.json(result);
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(400, error instanceof Error ? error.message : 'Action failed.');
        }
      }),
    );
  };

  requisitionAction('submit', companyManagementRoles, (id) => store.submitPurchaseRequisition(id));
  requisitionAction('approve', ['Admin', 'Manager'], (id, req) => {
    const requisition = store.getPurchaseRequisitionById(id)!;
    const total = requisition.items.reduce((sum, i) => sum + (Number(i.quantity) || 0) * (Number(i.estimatedUnitCost) || 0), 0);
    requireApprovalLimit(req, requisition.companyId, total, { en: 'requisitions' });
    return store.approvePurchaseRequisition(id);
  });
  requisitionAction('reject', ['Admin', 'Manager'], (id, req) =>
    store.rejectPurchaseRequisition(id, optionalString(asRecord(req.body, 'body').reason)),
  );
  requisitionAction('convert', companyManagementRoles, (id, req) =>
    store.convertRequisitionToPurchaseOrder(
      id,
      requiredString(asRecord(req.body, 'body').supplierId, 'supplierId'),
    ),
  );

  app.get(
    '/companies/:companyId/sales-orders',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listSalesOrders(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/sales-orders',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const items = parseSalesOrderItems(body.items);
      const contactId = optionalString(body.contactId);
      const clientId = requiredString(body.clientId, 'clientId');
      ensureClientBelongsToCompany(clientId, req.params.companyId);
      ensureSalesItemsBelongToCompany(items, req.params.companyId);
      const expectedDate = optionalDateInput(body.expectedDate);
      const order = creditGuard(req, req.params.companyId, clientId, () => withActor(req, () =>
        store.createSalesOrder({
          companyId: req.params.companyId,
          clientId,
          contactId: contactId ?? undefined,
          orderDate: new Date(requiredDateInput(body.orderDate, 'orderDate')),
          expectedDate: expectedDate ? new Date(expectedDate) : undefined,
          status: enumValue(body.status ?? 'Draft', 'status', salesOrderStatuses),
          items,
          notes: optionalString(body.notes),
        }),
      ));
      autoConvertContactToClient(contactId, req.params.companyId);
      res.status(201).json(order);
    }),
  );

  app.put(
    '/sales-orders/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getSalesOrderById(req.params.id);
      if (!existing) throw new HttpError(404, 'Sales order not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const items = body.items !== undefined ? parseSalesOrderItems(body.items) : undefined;
      if (items) ensureSalesItemsBelongToCompany(items, existing.companyId);
      const clientId = body.clientId !== undefined ? requiredString(body.clientId, 'clientId') : undefined;
      if (clientId) ensureClientBelongsToCompany(clientId, existing.companyId);
      const contactId = body.contactId !== undefined ? optionalString(body.contactId) ?? null : undefined;
      if (contactId) {
        const contact = store.getContactById(contactId);
        if (!contact || !store.sameContactBook(contact.companyId, existing.companyId)) throw new HttpError(400, 'Contact does not belong to this company.');
      }
      const expectedDate = body.expectedDate === null || body.expectedDate === '' ? null : optionalDateInput(body.expectedDate);
      try {
        res.json(creditGuard(req, existing.companyId, clientId ?? existing.clientId, () => withActor(req, () => store.updateSalesOrder(existing.id, {
          clientId,
          contactId,
          orderDate: body.orderDate !== undefined ? new Date(requiredDateInput(body.orderDate, 'orderDate')) : undefined,
          expectedDate: expectedDate === null ? null : expectedDate ? new Date(expectedDate) : undefined,
          items,
          notes: body.notes !== undefined ? optionalString(body.notes) ?? null : undefined,
        }))));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update sales order.');
      }
    }),
  );

  // ── Approval chains: deciding a document (purchase-order and expense routes use this too) ──
  /**
   * The documents approvals know: how each reads in an inbox, what happens to
   * it when its request ends, and how to load it back. Wave-1 types register
   * here as they are wired (spec 2026-11-03-approvals-design).
   */
  type ApprovalDoc = {
    summary: (docId: string) => { companyId: string; number: string; amount: number; party: string | null; date: Date; reason?: string | null } | undefined;
    settle: (req: AuthedRequest, docId: string, outcome: 'approved' | 'rejected' | 'changes_requested', note?: string) => void;
    load: (docId: string) => object | undefined;
  };
  const approvalDocs: Partial<Record<ApprovalDocType, ApprovalDoc>> = {
    purchase_order: {
      summary: (id) => {
        const po = store.getPurchaseOrderById(id);
        return po ? { companyId: po.companyId, number: po.orderNumber, amount: po.totalAmount, party: po.supplierName, date: po.orderDate } : undefined;
      },
      settle: (req, id, outcome, note) => {
        const by = req.user!.name || req.user!.email;
        withActor(req, () => store.settlePurchaseOrderApproval(id, outcome === 'approved' ? 'approved' : 'rejected', by, note));
      },
      load: (id) => store.getPurchaseOrderById(id),
    },
    expense: {
      summary: (id) => {
        const ex = store.getExpenseById(id);
        return ex ? { companyId: ex.companyId, number: ex.category, amount: ex.amount, party: ex.vendor ?? null, date: ex.expenseDate } : undefined;
      },
      settle: (req, id, outcome) => withActor(req, () => store.settleExpenseApproval(id, outcome === 'approved' ? 'approved' : 'rejected')),
      load: (id) => store.getExpenseById(id),
    },
  };
  // Documents whose state follows the request itself (the store refuses their next step until approved).
  const followsRequest = (summary: ApprovalDoc['summary'], load: ApprovalDoc['load']): ApprovalDoc => ({ summary, load, settle: () => undefined });
  approvalDocs.vendor_bill = followsRequest((id) => {
    const b = store.getVendorBillById(id);
    return b ? { companyId: b.companyId, number: b.billNumber, amount: Number(b.amount) || 0, party: b.vendorName, date: new Date(b.issueDate) } : undefined;
  }, (id) => store.getVendorBillById(id));
  approvalDocs.invoice = followsRequest((id) => {
    const inv = store.getInvoiceById(id);
    return inv ? { companyId: inv.companyId, number: inv.invoiceNumber, amount: Number(inv.total) || 0, party: store.getClientById(inv.clientId)?.name ?? null, date: new Date(inv.issueDate) } : undefined;
  }, (id) => store.getInvoiceById(id));
  approvalDocs.quotation = followsRequest((id) => {
    const q = store.getQuotationById(id);
    // The approver sees the amount the request was raised on: optional lines included.
    return q ? { companyId: q.companyId, number: q.quoteNumber, amount: store.quotationApprovalAmount(q), party: store.getClientById(q.clientId)?.name ?? null, date: new Date(q.issueDate) } : undefined;
  }, (id) => store.getQuotationById(id));
  approvalDocs.payroll_run = followsRequest((id) => {
    const r = store.getPayrollRunById(id);
    return r ? { companyId: r.companyId, number: `Payroll ${r.period}`, amount: Number(r.totalNet) || 0, party: null, date: new Date(r.createdAt) } : undefined;
  }, (id) => store.getPayrollRunById(id));
  approvalDocs.document = followsRequest((id) => {
    const d = store.getDocumentById(id);
    // Approvers are not all among a private document's people: its name stays out.
    return d ? { companyId: d.companyId, number: store.library.isPrivate(documentRef(d)) ? 'Private document' : d.title, amount: 0, party: null, date: new Date(d.createdAt) } : undefined;
  }, (id) => store.getDocumentById(id));
  // Wave 2: the store moves these documents when their approval ends (leave, requisitions, held credit notes and payments).
  approvalDocs.leave_request = followsRequest((id) => {
    const l = store.getLeaveRequestById(id);
    const e = l ? store.getEmployeeById(l.employeeId) : undefined;
    const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
    return l ? { companyId: l.companyId, number: `${day(l.startDate)} → ${day(l.endDate)}`, amount: Number(l.days) || 0, party: e?.name ?? null, date: new Date(l.startDate), reason: l.reason?.trim() || null } : undefined;
  }, (id) => store.getLeaveRequestById(id));
  approvalDocs.attendance_permission = followsRequest((id) => {
    const p = store.getAttendancePermissionById(id);
    const e = p ? store.getEmployeeById(p.employeeId) : undefined;
    return p ? { companyId: p.companyId, number: `${p.date} · ${p.kind === 'late' ? 'late until' : 'leave from'} ${p.time}`, amount: 0, party: e?.name ?? null, date: new Date(`${p.date}T00:00:00Z`), reason: p.reason?.trim() || null } : undefined;
  }, (id) => store.getAttendancePermissionById(id));
  approvalDocs.purchase_requisition = followsRequest((id) => {
    const r = store.getPurchaseRequisitionById(id);
    const total = r ? r.items.reduce((sum, i) => sum + (Number(i.quantity) || 0) * (Number(i.estimatedUnitCost) || 0), 0) : 0;
    return r ? { companyId: r.companyId, number: r.requisitionNumber, amount: Number(total.toFixed(2)), party: r.department ?? null, date: new Date(r.createdAt) } : undefined;
  }, (id) => store.getPurchaseRequisitionById(id));
  const heldDoc = followsRequest((id) => {
    const h = store.getApprovalHold(id);
    // Named by what it is against (the bill or invoice), as "Payment VI-0001" / "Credit note on INV-0004".
    const target = h?.targetId ? (h.docType === 'vendor_payment' ? store.getVendorBillById(h.targetId)?.billNumber : `on ${store.getInvoiceById(h.targetId)?.invoiceNumber ?? ''}`) : undefined;
    return h ? { companyId: h.companyId, number: target ?? '', amount: h.amount, party: h.party, date: new Date(h.createdAt) } : undefined;
  }, (id) => store.getApprovalHold(id));
  approvalDocs.credit_note = heldDoc;
  approvalDocs.vendor_payment = heldDoc;
  const docSummary = (docType: ApprovalDocType, docId: string) => approvalDocs[docType]?.summary(docId);
  /** One person's decision on a document's request; when the request ends, the document follows. */
  const decideDocument = (req: AuthedRequest, docType: ApprovalDocType, docId: string, companyId: string, decision: 'approve' | 'reject' | 'send_back', note?: string) => {
    const user = req.user!;
    const doc = approvalDocs[docType];
    if (!doc) throw new HttpError(404, 'Document not found.');
    // N-5: an approval-chain step on a purchase order also respects the
    // purchasing.approve limit (POs are in the company currency).
    if (docType === 'purchase_order' && decision === 'approve') {
      const order = store.getPurchaseOrderById(docId);
      if (order) requireApprovalLimit(req, companyId, Number(order.totalAmount) || 0, { en: 'purchase orders' });
    }
    let outcome;
    try {
      outcome = store.decideApproval(docType, docId, { id: user.id, name: user.name || user.email }, decision, note);
    } catch (error) {
      if (error instanceof ApprovalError) throw new HttpError(409, error.message);
      throw error;
    }
    if (outcome === 'approved' || outcome === 'rejected' || outcome === 'changes_requested') doc.settle(req, docId, outcome, note);
    return { ...doc.load(docId), approvalSteps: store.approvals.steps(docType, docId), approval: store.approvalView(docType, docId) };
  };

  // Routes that live in their own modules (src/routes), registered in their original order.
  registerRecurringRoutes(app, routeContext);
  registerClientEmailRoutes(app, routeContext);
  registerSearchRoutes(app, routeContext);
  registerLibraryRoutes(app, routeContext);
  registerServiceRoutes(app, routeContext);
  registerApprovalRoutes(app, routeContext, { docSummary, decideDocument });
  registerIntercompanyRoutes(app, routeContext);
  registerGroupLinkRoutes(app, routeContext);
  registerAssistantRoutes(app, routeContext, options.assistant);
  registerReadPaperRoutes(app, routeContext, options.readPaper);
  registerNameSuggestionRoutes(app, routeContext, { chat: options.assistant?.chat });
  registerShipmentRoutes(app, routeContext);
  registerColdChainRoutes(app, routeContext);
  registerQualityRoutes(app, routeContext);
  registerFixedAssetRoutes(app, routeContext);
  registerBankReconciliationRoutes(app, routeContext);
  registerCustomerReturnRoutes(app, routeContext);

  app.patch(
    '/sales-orders/:id/status',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getSalesOrderById(req.params.id);
      if (!existing) throw new HttpError(404, 'Sales order not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const status = enumValue(body.status, 'status', salesOrderStatuses);
      if (status === 'Cancelled') requirePermission(req, existing.companyId, 'sales.cancel');
      let order;
      try {
        order = creditGuard(req, existing.companyId, existing.clientId, () => withActor(req, () =>
          store.updateSalesOrderStatus(req.params.id, status),
        ));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update sales order status.');
      }
      if (!order) throw new HttpError(404, 'Sales order not found.');
      res.json(order);
    }),
  );

  app.post(
    '/sales-orders/:id/invoice',
    authMiddleware,
    handler((req, res) => {
      const order = store.getSalesOrderById(req.params.id);
      if (!order) throw new HttpError(404, 'Sales order not found.');
      requireCompanyRoles(req, order.companyId, companyManagementRoles);
      if (order.status !== 'Confirmed') {
        throw new HttpError(400, 'Only confirmed sales orders can be invoiced.');
      }
      if (order.invoiceId) {
        const existingInvoice = store.getInvoiceById(order.invoiceId);
        if (existingInvoice) {
          res.json(existingInvoice);
          return;
        }
      }
      const body = asRecord(req.body ?? {}, 'body');
      const sourceQuote = store.getQuotationForSalesOrder(order.id);
      const issueDate = optionalDateInput(body.issueDate) || new Date().toISOString();
      const dueDate = optionalDateInput(body.dueDate)
        || new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
      const templateId = optionalString(body.templateId);
      if (templateId) {
        const template = store.getInvoiceTemplateById(templateId);
        if (
          !template
          || template.companyId !== order.companyId
          || (template.docType ?? 'invoice') !== 'invoice'
        ) {
          throw new HttpError(400, 'Invoice template does not belong to this company or document type.');
        }
      }
      const invoice = withActor(req, () =>
        store.createInvoice({
          companyId: order.companyId,
          clientId: order.clientId,
          salesOrderId: order.id,
          templateId,
          issueDate: new Date(issueDate),
          dueDate: new Date(dueDate),
          lineItems: order.items.map((item) => ({
            itemType: 'Manual',
            sku: item.sku,
            description: item.description,
            descriptionAr: item.descriptionAr,
            descriptionEn: item.descriptionEn,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discount: item.discount,
            discountType: item.discountType,
            amount: item.lineTotal,
          })),
          total: order.totalAmount,
          status: 'Draft',
          notes: optionalString(body.notes) || `Created from sales order ${order.orderNumber}.`,
          // An order made from a quotation bills in the quotation's currency and VAT.
          currency: optionalString(body.currency) ?? sourceQuote?.currency,
          exchangeRate: optionalNumber(body.exchangeRate) ?? (optionalString(body.currency) ? undefined : sourceQuote?.exchangeRate),
          taxRate: optionalNumber(body.taxRate) ?? sourceQuote?.taxRate,
        }),
      );
      res.status(201).json(invoice);
    }),
  );

  registerQuotationRoutes(app, routeContext);

  registerDeliveryRoutes(app, routeContext);

  registerWhatsappRoutes(app, routeContext, { live: liveHub, push });
  // WhatsApp campaigns send in small paced batches; a restart picks up where they stopped.
  if (process.env.NODE_ENV !== 'test') {
    let campaignPass = false;
    setInterval(() => {
      if (campaignPass) return;
      campaignPass = true;
      runCampaignPass(store, logger)
        // Open inboxes and campaign reports re-read (the signal carries no data).
        .then(({ companies }) => companies.forEach((companyId) => liveHub.publish({ companyId, topics: ['whatsapp'] })))
        .catch((error) => logger.error('[whatsapp] campaign pass failed', error))
        .finally(() => { campaignPass = false; });
    }, 5000).unref?.();
  }

  // ─── Credit notes ──────────────────────────────────────────────────────────

  app.get(
    '/companies/:companyId/credit-notes',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listCreditNotes(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/credit-notes',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const rawLines = Array.isArray(body.lineItems) ? body.lineItems : [];
      const lineItems = rawLines.map((raw) => {
        const line = asRecord(raw, 'lineItems[]');
        return {
          description: optionalString(line.description) ?? '',
          amount: requiredNumber(line.amount, 'amount'),
        };
      });
      try {
        const asked = withActor(req, () =>
          store.requestCreditNote({
            companyId: req.params.companyId,
            invoiceId: optionalString(body.invoiceId),
            clientId: optionalString(body.clientId),
            issueDate: body.issueDate !== undefined ? optionalDateInput(body.issueDate) : undefined,
            lineItems,
            reason: optionalString(body.reason),
          }),
        );
        // Held for approval: 202, nothing posted yet.
        if (asked.hold) res.status(202).json({ held: true, hold: asked.hold });
        else res.status(201).json(asked.creditNote);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not create credit note.');
      }
    }),
  );

  // ─── Held credit notes and payments (waiting for approval) ─────────────────

  app.get(
    '/companies/:companyId/approval-holds',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const docType = req.query.docType === 'credit_note' || req.query.docType === 'vendor_payment' ? req.query.docType : undefined;
      const statuses = ['pending', 'approved', 'failed', 'rejected', 'withdrawn'] as const;
      const status = statuses.find((x) => x === req.query.status);
      res.json(store.listApprovalHolds(req.params.companyId, { docType, targetId: optionalString(req.query.targetId), status }));
    }),
  );

  app.post(
    '/approval-holds/:id/withdraw',
    authMiddleware,
    handler((req, res) => {
      const hold = store.getApprovalHold(req.params.id);
      if (!hold) throw new HttpError(404, 'Not found.');
      requireCompanyAccess(req, hold.companyId);
      // Whoever asked, or whoever administers the company (Admin role, or ADMINISTRATION in v2).
      const isAdmin = store.approvals.people?.roleOf(req.user!.id, hold.companyId) === 'Admin' || allowsRule(req, hold.companyId, 'ADMINISTRATION');
      res.json(withActor(req, () => store.withdrawApprovalHold(hold.id, req.user!.id, isAdmin)));
    }),
  );

  app.post(
    '/invoices',
    authMiddleware,
    handler((req, res) => {
      const payload = parseInvoicePayload(req.body);
      requireCompanyRoles(req, payload.companyId!, companyManagementRoles);
      ensureClientBelongsToCompany(payload.clientId!, payload.companyId!);
      if (payload.salesOrderId) {
        const salesOrder = store.getSalesOrderById(payload.salesOrderId);
        if (!salesOrder || salesOrder.companyId !== payload.companyId || salesOrder.clientId !== payload.clientId) {
          throw new HttpError(400, 'Sales order does not belong to this company and client.');
        }
      }
      if (payload.templateId) {
        const template = store.getInvoiceTemplateById(payload.templateId);
        if (
          !template
          || template.companyId !== payload.companyId
          || (template.docType ?? 'invoice') !== 'invoice'
        ) {
          throw new HttpError(400, 'Invoice template does not belong to this company.');
        }
      }
      ensureTaskIdsBelongToCompany(
        (payload.lineItems || []).flatMap((item) => (item.taskId ? [item.taskId] : [])),
        payload.companyId!,
      );
      let invoice;
      try {
        invoice = creditGuard(req, payload.companyId!, payload.clientId, () => withActor(req, () =>
          store.createInvoice({
            invoiceNumber: payload.invoiceNumber,
            companyId: payload.companyId!,
            clientId: payload.clientId!,
            contactId: payload.contactId ?? undefined,
            salesOrderId: payload.salesOrderId,
            templateId: payload.templateId,
            issueDate: new Date(payload.issueDate!),
            dueDate: new Date(payload.dueDate!),
            lineItems: payload.lineItems!,
            total: 0,
            status: payload.status || 'Draft',
            notes: payload.notes,
            clientPoNumber: payload.clientPoNumber,
            currency: payload.currency,
            exchangeRate: payload.exchangeRate,
            taxRate: payload.taxRate,
            sentAt: payload.sentAt ? new Date(payload.sentAt) : undefined,
            paidAt: payload.paidAt ? new Date(payload.paidAt) : undefined,
          }),
        ));
      } catch (error: any) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error?.message || 'Could not create invoice.');
      }
      autoConvertContactToClient(payload.contactId ?? undefined, payload.companyId!);
      res.status(201).json(invoice);
    }),
  );

  app.get(
    '/invoices/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInvoiceById(req.params.id);
      if (!existing) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      res.json(existing);
    }),
  );

  app.patch(
    '/invoices/:id/status',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInvoiceById(req.params.id);
      if (!existing) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      let updated;
      try {
        updated = creditGuard(req, existing.companyId, existing.clientId, () => withActor(req, () =>
          store.updateInvoiceStatus(
            req.params.id,
            enumValue(body.status, 'status', invoiceStatuses),
          ),
        ));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update invoice status.');
      }
      if (!updated) throw new HttpError(404, 'Invoice not found.');
      res.json(updated);
    }),
  );

  app.put(
    '/invoices/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInvoiceById(req.params.id);
      if (!existing) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      // Once an invoice is sent, its money and parties are fixed: corrections go
      // through a credit note. Notes, LPO number, due date and template can still change.
      if (existing.status !== 'Draft') {
        const allowed = new Set(['notes', 'clientPoNumber', 'dueDate', 'templateId', 'overrideCreditLimit']);
        const changing = Object.keys(asRecord(req.body, 'body')).filter((k) => !allowed.has(k));
        if (changing.length) {
          throw new HttpError(409, `A ${existing.status.toLowerCase()} invoice cannot change ${changing.join(', ')}. Issue a credit note instead.`);
        }
      }
      const payload = parseInvoicePayload(req.body, { partial: true });
      const targetCompanyId = payload.companyId || existing.companyId;
      if (targetCompanyId !== existing.companyId) {
        requireCompanyRoles(req, targetCompanyId, companyManagementRoles);
      }
      const targetClientId = payload.clientId !== undefined ? payload.clientId : existing.clientId;
      const targetSalesOrderId = payload.salesOrderId !== undefined ? payload.salesOrderId : existing.salesOrderId;
      const targetTemplateId = payload.templateId !== undefined ? payload.templateId : existing.templateId;
      const targetLineItems = payload.lineItems ?? existing.lineItems;
      ensureClientBelongsToCompany(targetClientId, targetCompanyId);
      if (targetSalesOrderId) {
        const salesOrder = store.getSalesOrderById(targetSalesOrderId);
        if (!salesOrder || salesOrder.companyId !== targetCompanyId || salesOrder.clientId !== targetClientId) {
          throw new HttpError(400, 'Sales order does not belong to this company and client.');
        }
      }
      if (targetTemplateId) {
        const template = store.getInvoiceTemplateById(targetTemplateId);
        if (
          !template
          || template.companyId !== targetCompanyId
          || (template.docType ?? 'invoice') !== 'invoice'
        ) {
          throw new HttpError(400, 'Invoice template does not belong to this company.');
        }
      }
      ensureTaskIdsBelongToCompany(
        targetLineItems.flatMap((item) => (item.taskId ? [item.taskId] : [])),
        targetCompanyId,
      );
      let updated;
      try {
        updated = creditGuard(req, targetCompanyId, targetClientId, () => withActor(req, () =>
          store.updateInvoice(req.params.id, {
            ...payload,
            issueDate: payload.issueDate ? new Date(payload.issueDate) : undefined,
            dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
            sentAt: payload.sentAt ? new Date(payload.sentAt) : undefined,
            paidAt: payload.paidAt ? new Date(payload.paidAt) : undefined,
          }),
        ));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update invoice.');
      }
      if (!updated) throw new HttpError(404, 'Invoice not found.');
      res.json(updated);
    }),
  );

  app.get(
    '/invoices/:id/payments',
    authMiddleware,
    handler((req, res) => {
      const invoice = store.getInvoiceById(req.params.id);
      if (!invoice) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, invoice.companyId, companyManagementRoles);
      res.json(store.listPayments(req.params.id));
    }),
  );

  app.post(
    '/invoices/:id/payments',
    authMiddleware,
    handler((req, res) => {
      const invoice = store.getInvoiceById(req.params.id);
      if (!invoice) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, invoice.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const amount = requiredNumber(body.amount, 'amount');
      if (amount <= 0) {
        throw new HttpError(400, 'amount must be greater than zero.');
      }
      const paidAt = optionalDateInput(body.paidAt);
      let payment;
      try {
        payment = withActor(req, () =>
          store.createPayment({
            invoiceId: req.params.id,
            amount,
            method: optionalString(body.method),
            note: optionalString(body.note),
            paidAt: paidAt ? new Date(paidAt) : new Date(),
          }),
        );
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not create payment.');
      }
      res.status(201).json(payment);
    }),
  );

  /** Internal review mark: yellow or red with its reason, or null to remove it. */
  const parseReviewFlag = (raw: unknown): { flag: 'yellow' | 'red' | null; note?: string } => {
    const body = asRecord(raw, 'body');
    if (body.flag !== null && body.flag !== 'yellow' && body.flag !== 'red') throw new HttpError(400, 'flag must be yellow, red or null.');
    const note = optionalString(body.note)?.trim();
    if (body.flag && !note) throw new HttpError(400, 'Write what needs checking.');
    if (note && note.length > 500) throw new HttpError(400, 'The reason is too long (500 characters at most).');
    return { flag: body.flag, note };
  };

  app.patch(
    '/invoices/:id/review-flag',
    authMiddleware,
    handler((req, res) => {
      const record = store.getInvoiceById(req.params.id);
      if (!record) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, record.companyId, companyManagementRoles);
      const { flag, note } = parseReviewFlag(req.body);
      withActor(req, () => store.setReviewFlag('invoice', record.id, flag, note));
      res.json(store.getInvoiceById(record.id));
    }),
  );

  app.patch(
    '/vendor-bills/:id/review-flag',
    authMiddleware,
    handler((req, res) => {
      const record = store.getVendorBillById(req.params.id);
      if (!record) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, record.companyId, companyManagementRoles);
      const { flag, note } = parseReviewFlag(req.body);
      withActor(req, () => store.setReviewFlag('vendor_bill', record.id, flag, note));
      res.json(store.getVendorBillById(record.id));
    }),
  );

  /** The day money moved: required, and not in the future (a day ahead of UTC is still today somewhere). */
  const moneyDate = (value: unknown): Date => {
    const date = new Date(requiredDateInput(value, 'paidAt'));
    if (date.getTime() > Date.now() + 14 * 3_600_000) throw new HttpError(400, 'The payment date cannot be in the future.');
    return date;
  };

  app.patch(
    '/invoices/:id/payments/:paymentId',
    authMiddleware,
    handler((req, res) => {
      const record = store.getInvoiceById(req.params.id);
      if (!record) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, record.companyId, companyManagementRoles);
      if (!store.listPayments(req.params.id).some((p) => p.id === req.params.paymentId)) throw new HttpError(404, 'Payment not found.');
      const paidAt = moneyDate(asRecord(req.body, 'body').paidAt);
      let updated;
      try {
        updated = withActor(req, () => store.updateInvoicePaymentDate(req.params.paymentId, paidAt));
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not change the payment date.');
      }
      if (!updated) throw new HttpError(404, 'Payment not found.');
      res.json(updated);
    }),
  );

  app.delete(
    '/invoices/:id/payments/:paymentId',
    authMiddleware,
    handler((req, res) => {
      const invoice = store.getInvoiceById(req.params.id);
      if (!invoice) throw new HttpError(404, 'Invoice not found.');
      requireCompanyRoles(req, invoice.companyId, companyManagementRoles);
      const exists = store.listPayments(req.params.id).some((p) => p.id === req.params.paymentId);
      if (!exists) throw new HttpError(404, 'Payment not found.');
      let updated;
      try {
        updated = withActor(req, () => store.reverseInvoicePayment(req.params.paymentId));
      } catch (error) {
        throw new HttpError(
          400,
          error instanceof Error ? error.message : 'Could not reverse payment.',
        );
      }
      if (!updated) throw new HttpError(404, 'Payment not found.');
      res.json(updated);
    }),
  );

  app.post(
    '/companies/:companyId/invoices/bulk-status',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const targetStatus = enumValue(body.targetStatus, 'targetStatus', invoiceStatuses);
      const invoiceIds = body.invoiceIds ? stringArray(body.invoiceIds, 'invoiceIds') : undefined;
      const currentStatus =
        body.currentStatus !== undefined
          ? enumValue(body.currentStatus, 'currentStatus', invoiceStatuses)
          : undefined;
      let invoices = store.listInvoices(req.params.companyId);
      if (invoiceIds?.length) {
        const allowedIds = new Set(invoiceIds);
        invoices = invoices.filter((invoice) => allowedIds.has(invoice.id));
      } else if (currentStatus) {
        invoices = invoices.filter((invoice) => invoice.status === currentStatus);
      }
      let updated;
      try {
        updated = invoices
          .map((invoice) => creditGuard(req, req.params.companyId, invoice.clientId, () => withActor(req, () => store.updateInvoiceStatus(invoice.id, targetStatus))))
          .filter(Boolean);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update invoice statuses.');
      }
      res.json({ updatedCount: updated.length, items: updated });
    }),
  );

  app.get(
    '/companies/:companyId/finance/accounts',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listLedgerAccounts(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/finance/accounts',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      let account;
      try {
        account = store.createLedgerAccount({
          companyId: req.params.companyId,
          name: requiredString(body.name, 'name', { min: 2 }),
          type: enumValue(body.type, 'type', ledgerAccountTypes),
          detailType: optionalString(body.detailType),
          description: optionalString(body.description),
          isActive: optionalBoolean(body.isActive) ?? true,
          isSystem: Boolean(body.isSystem),
        });
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not create ledger account.');
      }
      res.status(201).json(account);
    }),
  );

  app.put(
    '/finance/accounts/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getLedgerAccountById(req.params.id);
      if (!existing) throw new HttpError(404, 'Ledger account not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      let account;
      try {
        account = store.updateLedgerAccount(req.params.id, {
          name: body.name !== undefined ? requiredString(body.name, 'name', { min: 2 }) : undefined,
          type: body.type !== undefined ? enumValue(body.type, 'type', ledgerAccountTypes) : undefined,
          detailType: body.detailType !== undefined ? optionalString(body.detailType) : undefined,
          description: body.description !== undefined ? optionalString(body.description) : undefined,
          isActive: body.isActive !== undefined ? optionalBoolean(body.isActive) ?? false : undefined,
        });
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not update ledger account.');
      }
      if (!account) throw new HttpError(404, 'Ledger account not found.');
      res.json(account);
    }),
  );

  app.delete(
    '/finance/accounts/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getLedgerAccountById(req.params.id);
      if (!existing) throw new HttpError(404, 'Ledger account not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      try {
        const deleted = store.deleteLedgerAccount(req.params.id);
        if (!deleted) throw new HttpError(404, 'Ledger account not found.');
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not delete ledger account.');
      }
      res.status(204).end();
    }),
  );

  app.get(
    '/companies/:companyId/finance/journal',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      res.json(store.listJournalEntries(req.params.companyId, limit));
    }),
  );

  app.post(
    '/companies/:companyId/finance/journal',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const lines = parseJournalLines(body.lines);
      ensureJournalLinesBelongToCompany(lines, req.params.companyId);
      let entry;
      try {
        entry = withActor(req, () =>
          store.createJournalEntry({
            companyId: req.params.companyId,
            memo: optionalString(body.memo),
            entryDate: new Date(requiredDateInput(body.entryDate, 'entryDate')),
            sourceType: enumValue(
              body.sourceType ?? 'manual',
              'sourceType',
              ['manual', 'invoice', 'invoice_payment', 'vendor_bill', 'vendor_bill_payment'],
            ),
            sourceId: optionalString(body.sourceId),
            lines,
          }),
        );
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not post journal entry.');
      }
      res.status(201).json(entry);
    }),
  );

  app.post(
    '/journal-entries/:id/reverse',
    authMiddleware,
    handler((req, res) => {
      const entry = store.getJournalEntryById(req.params.id);
      if (!entry) throw new HttpError(404, 'Journal entry not found.');
      requireCompanyRoles(req, entry.companyId, companyManagementRoles);
      const body = asRecord(req.body ?? {}, 'body');
      try {
        res.status(201).json(withActor(req, () => store.reverseJournalEntry(entry.id, {
          entryDate: body.entryDate !== undefined ? new Date(requiredDateInput(body.entryDate, 'entryDate')) : undefined,
          reason: optionalString(body.reason),
        })));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        const message = error instanceof Error ? error.message : 'Could not reverse the entry.';
        // Refusals about what the entry is are conflicts; a closed period or bad date is bad input.
        throw new HttpError(/reversed|document/.test(message) ? 409 : 400, message);
      }
    }),
  );

  // Payables filter "payment details saved": per bill, saved / none. Hidden
  // entirely from whoever may not see payout details.
  app.get(
    '/companies/:companyId/finance/vendor-bills/payee-details',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      if (!seesField(req, req.params.companyId, 'payout_details')) { res.json({ hidden: true, bills: {} }); return; }
      res.json({ hidden: false, bills: store.vendorBillPayeeDetails(req.params.companyId) });
    }),
  );

  // Receivables filter "sent to client": when each invoice was last emailed or sent by WhatsApp.
  app.get(
    '/companies/:companyId/invoices/sent',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.invoiceSendTimes(req.params.companyId));
    }),
  );

  app.get(
    '/companies/:companyId/finance/vendor-bills',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listVendorBills(req.params.companyId));
    }),
  );

  // ─── Three-way invoice matching ─────────────────────────────────────────────
  app.get(
    '/companies/:companyId/bill-matches',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listBillMatches(req.params.companyId));
    }),
  );
  app.get(
    '/vendor-bills/:id/match',
    authMiddleware,
    handler((req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      res.json(store.getBillMatch(req.params.id));
    }),
  );

  app.get(
    '/companies/:companyId/finance/supplier-payables',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listSupplierPayables(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/finance/vendor-bills',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const paidAt = optionalDateInput(body.paidAt);
      const expenseAccountId = optionalString(body.expenseAccountId);
      ensureLedgerAccountBelongsToCompany(expenseAccountId, req.params.companyId);
      const supplierId = optionalString(body.supplierId);
      const supplier = ensureSupplierBelongsToCompany(supplierId, req.params.companyId);
      const purchaseOrderId = optionalString(body.purchaseOrderId);
      const purchaseOrder = ensurePurchaseOrderBelongsToCompany(purchaseOrderId, req.params.companyId);
      if (purchaseOrder && supplier && purchaseOrder.supplierId && purchaseOrder.supplierId !== supplier.id) {
        throw new HttpError(400, 'purchaseOrderId does not match the selected supplier.');
      }
      const issueDate = new Date(requiredDateInput(body.issueDate, 'issueDate'));
      const derivedSupplier = supplier || ensureSupplierBelongsToCompany(purchaseOrder?.supplierId, req.params.companyId);
      const dueDateInput = optionalDateInput(body.dueDate);
      const dueDate = dueDateInput
        ? new Date(dueDateInput)
        : new Date(
            issueDate.getTime() +
              ((derivedSupplier?.paymentTermsDays ?? 0) * 24 * 60 * 60 * 1000),
          );
      const amount =
        optionalNumber(body.amount) ??
        (purchaseOrder ? purchaseOrder.totalAmount : undefined);
      if (amount === undefined || amount <= 0) {
        throw new HttpError(400, 'amount must be greater than zero.');
      }
      if (purchaseOrder) {
        const payableSummary = store
          .listPurchaseOrderPayables(req.params.companyId)
          .find((summary) => summary.purchaseOrderId === purchaseOrder.id);
        if (payableSummary && amount > payableSummary.remainingToBill + 0.0001) {
          throw new HttpError(
            400,
            `amount exceeds the remaining purchase order amount (${payableSummary.remainingToBill.toFixed(2)}).`,
          );
        }
      }
      let bill;
      try {
        bill = withActor(req, () =>
          store.createVendorBill({
            companyId: req.params.companyId,
            vendorName:
              derivedSupplier?.name ||
              purchaseOrder?.supplierName ||
              requiredString(body.vendorName, 'vendorName', { min: 2 }),
            supplierId: derivedSupplier?.id,
            purchaseOrderId: purchaseOrder?.id,
            referenceInvoiceNumber: optionalString(body.referenceInvoiceNumber),
            issueDate,
            dueDate,
            amount,
            taxRate: optionalNumber(body.taxRate),
            vatTreatment: body.vatTreatment == null || body.vatTreatment === '' ? undefined : enumValue(body.vatTreatment, 'vatTreatment', ['standard', 'zero', 'exempt', 'out_of_scope'] as VatTreatment[]),
            status: enumValue(body.status ?? 'Draft', 'status', vendorBillStatuses),
            notes: optionalString(body.notes),
            expenseAccountId,
            paidAt: paidAt ? new Date(paidAt) : undefined,
          }),
        );
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not create vendor bill.');
      }
      res.status(201).json(bill);
    }),
  );

  app.patch(
    '/vendor-bills/:id/status',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getVendorBillById(req.params.id);
      if (!existing) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      let updated;
      try {
        updated = withActor(req, () =>
          store.updateVendorBillStatus(
            req.params.id,
            enumValue(body.status, 'status', vendorBillStatuses),
          ),
        );
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not update vendor bill status.');
      }
      if (!updated) throw new HttpError(404, 'Vendor bill not found.');
      res.json(updated);
    }),
  );

  app.put(
    '/vendor-bills/:id',
    authMiddleware,
    handler((req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      if (bill.status !== 'Draft') throw new HttpError(409, 'Only a draft vendor bill can be edited. Reverse its payments or delete it instead.');
      const body = asRecord(req.body, 'body');
      const has = (k: string) => body[k] !== undefined;
      const expenseAccountId = has('expenseAccountId') ? optionalString(body.expenseAccountId) : undefined;
      ensureLedgerAccountBelongsToCompany(expenseAccountId, bill.companyId);
      // An emptied field is cleared (null); an absent one is left as it is (undefined).
      const cleared = (k: string) => (has(k) ? optionalString(body[k]) ?? null : undefined);
      const supplierId = cleared('supplierId');
      ensureSupplierBelongsToCompany(supplierId ?? undefined, bill.companyId);
      res.json(withActor(req, () => store.updateVendorBill(bill.id, {
        vendorName: has('vendorName') ? requiredString(body.vendorName, 'vendorName', { min: 1 }) : undefined,
        supplierId,
        referenceInvoiceNumber: cleared('referenceInvoiceNumber'),
        issueDate: has('issueDate') ? new Date(requiredDateInput(body.issueDate, 'issueDate')) : undefined,
        dueDate: has('dueDate') ? new Date(requiredDateInput(body.dueDate, 'dueDate')) : undefined,
        amount: has('amount') ? requiredNumber(body.amount, 'amount') : undefined,
        taxRate: has('taxRate') ? requiredNumber(body.taxRate, 'taxRate') : undefined,
        vatTreatment: has('vatTreatment') ? (body.vatTreatment == null || body.vatTreatment === '' ? null : enumValue(body.vatTreatment, 'vatTreatment', ['standard', 'zero', 'exempt', 'out_of_scope'] as VatTreatment[])) : undefined,
        notes: cleared('notes'),
        expenseAccountId,
      })));
    }),
  );

  app.get(
    '/vendor-bills/:id/payee',
    authMiddleware,
    handler((req, res) => {
      // Who the bill pays and where to send it: shown while recording a payment.
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      const contact = store.findVendorBillPayee(bill.id);
      if (!contact) { res.json({ contact: null }); return; }
      // No saved details = an empty list (not a missing field), so the window can
      // tell "nothing saved" apart from "hidden from you" after masking.
      const masked = maskFor(req, contact.companyId, 'contact', { ...contact, payoutAccounts: contact.payoutAccounts ?? [] });
      res.json({ contact: { id: masked.id, name: masked.name, phone: masked.phone, payoutAccounts: masked.payoutAccounts } });
    }),
  );

  app.get(
    '/vendor-bills/:id/payments',
    authMiddleware,
    handler((req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      res.json(store.listVendorBillPayments(req.params.id));
    }),
  );

  app.post(
    '/vendor-bills/:id/payments',
    authMiddleware,
    handler((req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const amount = requiredNumber(body.amount, 'amount');
      if (amount <= 0) {
        throw new HttpError(400, 'amount must be greater than zero.');
      }
      let result;
      try {
        result = withActor(req, () =>
          store.requestVendorPayment({
            billId: req.params.id,
            amount,
            method: optionalString(body.method),
            note: optionalString(body.note),
            paidAt: optionalDateInput(body.paidAt)
              ? new Date(requiredDateInput(body.paidAt, 'paidAt'))
              : new Date(),
          }),
        );
      } catch (error: any) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error?.message || 'Could not create vendor bill payment.');
      }
      // Held for approval: 202, nothing paid yet.
      if (result.hold) res.status(202).json({ held: true, hold: result.hold, bill: result.bill });
      else res.status(201).json(result);
    }),
  );

  app.patch(
    '/vendor-bills/:id/payments/:paymentId',
    authMiddleware,
    handler((req, res) => {
      const record = store.getVendorBillById(req.params.id);
      if (!record) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, record.companyId, companyManagementRoles);
      if (!store.listVendorBillPayments(req.params.id).some((p) => p.id === req.params.paymentId)) throw new HttpError(404, 'Payment not found.');
      const paidAt = moneyDate(asRecord(req.body, 'body').paidAt);
      let updated;
      try {
        updated = withActor(req, () => store.updateVendorBillPaymentDate(req.params.paymentId, paidAt));
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not change the payment date.');
      }
      if (!updated) throw new HttpError(404, 'Payment not found.');
      res.json(updated);
    }),
  );

  app.delete(
    '/vendor-bills/:id/payments/:paymentId',
    authMiddleware,
    handler((req, res) => {
      const bill = store.getVendorBillById(req.params.id);
      if (!bill) throw new HttpError(404, 'Vendor bill not found.');
      requireCompanyRoles(req, bill.companyId, companyManagementRoles);
      const exists = store.listVendorBillPayments(req.params.id).some((p) => p.id === req.params.paymentId);
      if (!exists) throw new HttpError(404, 'Payment not found.');
      let updated;
      try {
        updated = withActor(req, () => store.reverseVendorBillPayment(req.params.paymentId));
      } catch (error) {
        throw new HttpError(
          400,
          error instanceof Error ? error.message : 'Could not reverse vendor bill payment.',
        );
      }
      if (!updated) throw new HttpError(404, 'Payment not found.');
      res.json(updated);
    }),
  );

  app.post(
    '/companies/:companyId/finance/vendor-bills/bulk-status',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const targetStatus = enumValue(body.targetStatus, 'targetStatus', vendorBillStatuses);
      const billIds = body.billIds ? stringArray(body.billIds, 'billIds') : undefined;
      const currentStatus =
        body.currentStatus !== undefined
          ? enumValue(body.currentStatus, 'currentStatus', vendorBillStatuses)
          : undefined;
      let bills = store.listVendorBills(req.params.companyId);
      if (billIds?.length) {
        const idSet = new Set(billIds);
        bills = bills.filter((bill) => idSet.has(bill.id));
      } else if (currentStatus) {
        bills = bills.filter((bill) => bill.status === currentStatus);
      }
      let updated;
      try {
        updated = bills
          .map((bill) => withActor(req, () => store.updateVendorBillStatus(bill.id, targetStatus)))
          .filter(Boolean);
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not apply bulk status update.');
      }
      res.json({ updatedCount: updated.length, items: updated });
    }),
  );

  app.get(
    '/companies/:companyId/finance/overview',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.getFinanceOverview(req.params.companyId));
    }),
  );

  app.get(
    '/companies/:companyId/finance/aging',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const asOf = req.query.asOf ? new Date(String(req.query.asOf)) : new Date();
      if (Number.isNaN(asOf.getTime())) {
        throw new HttpError(400, 'asOf must be a valid date.');
      }
      res.json({
        asOf,
        receivables: store.getReceivablesAging(req.params.companyId, asOf),
        payables: store.getPayablesAging(req.params.companyId, asOf),
        group: store.getGroupAging(req.params.companyId, asOf),
      });
    }),
  );

  app.get(
    '/companies/:companyId/finance/accounts/:accountId/activity',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const from = req.query.from ? new Date(String(req.query.from)) : undefined;
      const to = req.query.to ? new Date(String(req.query.to)) : undefined;
      if (from && Number.isNaN(from.getTime())) {
        throw new HttpError(400, 'from must be a valid date.');
      }
      if (to && Number.isNaN(to.getTime())) {
        throw new HttpError(400, 'to must be a valid date.');
      }
      const limit = req.query.limit ? Number(req.query.limit) : undefined;
      try {
        res.json(
          store.getAccountActivity(req.params.companyId, req.params.accountId, {
            from,
            to,
            limit,
          }),
        );
      } catch (error: any) {
        throw new HttpError(404, error?.message || 'Account activity not found.');
      }
    }),
  );

  app.get(
    '/companies/:companyId/finance/trial-balance',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const asOf = req.query.asOf ? new Date(String(req.query.asOf)) : new Date();
      if (Number.isNaN(asOf.getTime())) {
        throw new HttpError(400, 'asOf must be a valid date.');
      }
      res.json(store.getTrialBalance(req.params.companyId, asOf));
    }),
  );

  app.get(
    '/companies/:companyId/finance/profit-and-loss',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const from = req.query.from ? new Date(String(req.query.from)) : undefined;
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      if (from && Number.isNaN(from.getTime())) {
        throw new HttpError(400, 'from must be a valid date.');
      }
      if (Number.isNaN(to.getTime())) {
        throw new HttpError(400, 'to must be a valid date.');
      }
      res.json(store.getProfitAndLoss(req.params.companyId, from, to));
    }),
  );

  app.get(
    '/companies/:companyId/payables/pending',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.listPendingPayables(req.params.companyId));
    }),
  );

  app.post(
    '/companies/:companyId/payables/pending/bill',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const sourceType = enumValue(body.sourceType, 'sourceType', [
        'purchase_order',
        'campaign_deliverable',
      ] as const) as 'purchase_order' | 'campaign_deliverable';
      try {
        const bill = withActor(req, () =>
          store.billPendingPayable(req.params.companyId, {
            sourceType,
            sourceId: requiredString(body.sourceId, 'sourceId', { min: 1 }),
            amount: optionalNumber(body.amount),
            issueDate: body.issueDate ? new Date(requiredDateInput(body.issueDate, 'issueDate')) : undefined,
            dueDate: body.dueDate ? new Date(requiredDateInput(body.dueDate, 'dueDate')) : undefined,
            notes: optionalString(body.notes),
            referenceInvoiceNumber: optionalString(body.referenceInvoiceNumber),
          }),
        );
        res.status(201).json(bill);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not raise the bill.');
      }
    }),
  );

  /** Each employee's wage and entitlement are salary (own line shown); the totals stay. */
  const gratuityFor = <R extends { companyId: string; lines: GratuityLine[] }>(req: AuthedRequest, report: R): R => {
    const userOf = new Map(store.listEmployees(report.companyId).map((e) => [e.id, e.userId]));
    return {
      ...report,
      lines: report.lines.map((line) => maskFor(req, report.companyId, 'gratuity_line', line, { self: userOf.get(line.employeeId) === req.user!.id })),
    };
  };

  app.get(
    '/companies/:companyId/hr/gratuity',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const asOf = req.query.asOf ? new Date(String(req.query.asOf)) : new Date();
      if (Number.isNaN(asOf.getTime())) throw new HttpError(400, 'asOf must be a valid date.');
      res.json(gratuityFor(req, store.getGratuityLiability(req.params.companyId, asOf)));
    }),
  );

  app.post(
    '/companies/:companyId/hr/gratuity/accrue',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body ?? {}, 'body');
      const asOf = body.asOf ? new Date(requiredDateInput(body.asOf, 'asOf')) : new Date();
      if (Number.isNaN(asOf.getTime())) throw new HttpError(400, 'asOf must be a valid date.');
      try {
        res.json(gratuityFor(req, withActor(req, () => store.accrueGratuity(req.params.companyId, asOf))));
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not accrue gratuity.');
      }
    }),
  );

  app.post(
    '/companies/:companyId/finance/revalue-foreign-balances',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const asOf = body.asOf ? new Date(requiredDateInput(body.asOf, 'asOf')) : new Date();
      if (Number.isNaN(asOf.getTime())) {
        throw new HttpError(400, 'asOf must be a valid date.');
      }
      const rawRates = asRecord(body.rates, 'rates');
      const rates: Record<string, number> = {};
      for (const [code, value] of Object.entries(rawRates)) {
        const rate = optionalNumber(value);
        if (rate === undefined || !(rate > 0)) {
          throw new HttpError(400, `rates.${code} must be a positive number.`);
        }
        rates[code] = rate;
      }
      if (Object.keys(rates).length === 0) {
        throw new HttpError(400, 'Supply at least one closing rate, e.g. { "rates": { "OMR": 2.6 } }.');
      }
      try {
        res.json(withActor(req, () => store.revalueForeignBalances(req.params.companyId, asOf, rates)));
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not revalue balances.');
      }
    }),
  );

  app.get(
    '/companies/:companyId/dashboard',
    authMiddleware,
    handler((req, res) => {
      requireCompanyAccess(req, req.params.companyId);
      // A group company's dashboard can cover its whole tree; the filter only narrows it.
      if (req.query.scope === 'tree') {
        const asked = askedCompanyIds(req.query.companyIds);
        // A company that keeps its own work stays out of the group's figures and work.
        const tree = store.sharedTreeIds(req.params.companyId).filter((id) => !asked || asked.has(id));
        // The super admin sees each one as a line of its own, never in the totals.
        const separate = req.user!.isSuperAdmin && !asked
          ? subtreeIds(store.companyTreeNodes(), req.params.companyId).filter((id) => !tree.includes(id) && !store.isTrainingCompany(id))
          : [];
        const days = req.query.days === undefined ? 30 : Number(req.query.days);
        if (!(INSIGHT_PERIODS as readonly number[]).includes(days)) throw new HttpError(400, 'days must be 30, 90 or 365.');
        return res.json({
          ...groupDashboard({ store, allowsRule, viewerOf, accessibleCompanyIds }, req, req.params.companyId, tree),
          // The person's own work across the same companies (group-dashboard.ts).
          mine: groupMyWork({ store, allowsKey, viewerOf, accessibleCompanyIds }, req, req.params.companyId, tree, days),
          // The group's period figures (cash, sales, tasks), merged (group-dashboard.ts).
          insights: groupInsights({ store, allowsRule, accessibleCompanyIds }, req, req.params.companyId, tree, days),
          separate: separate.map((id) => groupDashboard({ store, allowsRule, viewerOf, accessibleCompanyIds }, req, id, [id])),
        });
      }
      // v2: company access and the declared dashboard.view decide, so a
      // person reached through a group gets in. Legacy/shadow: a role here.
      const companyRole = engine === 'v2'
        ? store.authz.mainLegacyRole(req.user!.id, req.params.companyId)
        : getEffectiveRole(req.user!, req.params.companyId) ?? undefined;
      if (engine !== 'v2' && !companyRole) {
        throw new HttpError(403, 'You do not have a role in this company.');
      }
      // The variant follows permissions: operations and finance together is
      // the full view, either alone its own view, neither the personal view.
      // Each built-in role lands on the variant it always had.
      const operations = allowsRule(req, req.params.companyId, 'DASHBOARD_OPERATIONS_READ');
      const finance = allowsRule(req, req.params.companyId, 'DASHBOARD_FINANCE_READ');
      const variant: UserRole = operations && finance
        ? 'Admin'
        : operations ? 'Manager' : finance ? 'Accountant' : 'Employee';
      res.json(store.getDashboardPayload(req.params.companyId, {
        userId: req.user!.id, role: variant, companyRole,
        visibleTo: viewerOf(req),
      }));
    }),
  );

  app.get(
    '/companies/:companyId/dashboard/insights',
    authMiddleware,
    handler((req, res) => {
      requireCompanyAccess(req, req.params.companyId);
      if (!getEffectiveRole(req.user!, req.params.companyId)) {
        throw new HttpError(403, 'You do not have a role in this company.');
      }
      const days = req.query.days === undefined ? 30 : Number(req.query.days);
      if (!(INSIGHT_PERIODS as readonly number[]).includes(days)) throw new HttpError(400, 'days must be 30, 90 or 365.');
      // The same variant as the dashboard itself.
      const operations = allowsRule(req, req.params.companyId, 'DASHBOARD_OPERATIONS_READ');
      const finance = allowsRule(req, req.params.companyId, 'DASHBOARD_FINANCE_READ');
      const variant: UserRole = operations && finance
        ? 'Admin'
        : operations ? 'Manager' : finance ? 'Accountant' : 'Employee';
      res.json(dashboardInsights(store, req.params.companyId, { userId: req.user!.id, variant }, days));
    }),
  );

  app.get(
    '/companies/:companyId/reports/management-summary',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const summary = store.getManagementReportSummary(req.params.companyId);
      // Item cost (cost_prices) and event metadata go through the mask.
      res.json({
        ...summary,
        lowStockItems: summary.lowStockItems.map((item) => maskFor(req, req.params.companyId, 'item', item)),
        recentActivity: summary.recentActivity.map((event) => maskEvent(req, event)),
      });
    }),
  );

  app.get(
    '/companies/:companyId/reports/export/:dataset',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager', 'Accountant']);
      const { companyId, dataset } = req.params;
      const safeDate = new Date().toISOString().slice(0, 10);
      let filename = `report-${dataset}-${safeDate}.csv`;
      let csv: string | undefined;
      const summary = store.getManagementReportSummary(companyId);

      if (dataset === 'management-kpis') {
        csv = toCsv(
          ['section', 'metric', 'value'],
          [
            ['finance', 'openReceivables', summary.finance.openReceivables],
            ['finance', 'openPayables', summary.finance.openPayables],
            ['finance', 'paidThisMonth', summary.finance.paidThisMonth],
            ['finance', 'paidPayablesThisMonth', summary.finance.paidPayablesThisMonth],
            ['finance', 'billedThisMonth', summary.finance.billedThisMonth],
            ['inventory', 'totalItems', summary.inventory.totalItems],
            ['inventory', 'stockValue', summary.inventory.stockValue],
            ['inventory', 'lowStockCount', summary.inventory.lowStockCount],
            ['inventory', 'outOfStockCount', summary.inventory.outOfStockCount],
            ['purchases', 'openOrders', summary.purchases.openOrders],
            ['purchases', 'orderedSpend', summary.purchases.orderedSpend],
            ['purchases', 'awaitingReceiptUnits', summary.purchases.awaitingReceiptUnits],
            ['purchases', 'unbilledValue', summary.purchases.unbilledValue],
          ],
        );
      } else if (dataset === 'clients') {
        csv = toCsv(
          ['clientName', 'invoiceCount', 'totalBilled', 'paidAmount', 'outstandingAmount'],
          summary.topClients.map((client) => [
            client.clientName,
            client.invoiceCount,
            client.totalBilled,
            client.paidAmount,
            client.outstandingAmount,
          ]),
        );
      } else if (dataset === 'suppliers') {
        csv = toCsv(
          [
            'supplierName',
            'purchaseOrderCount',
            'totalOrderedAmount',
            'totalBilledAmount',
            'openPayables',
            'remainingToBill',
          ],
          summary.topSuppliers.map((supplier) => [
            supplier.supplierName,
            supplier.purchaseOrderCount,
            supplier.totalOrderedAmount,
            supplier.totalBilledAmount,
            supplier.openPayables,
            supplier.remainingToBill,
          ]),
        );
      } else if (dataset === 'inventory-alerts') {
        const showCost = seesField(req, companyId, 'cost_prices');
        csv = toCsv(
          ['sku', 'name', 'category', 'onHand', 'reorderPoint', ...(showCost ? ['unitCost'] : []), 'location'],
          summary.lowStockItems.map((item) => [
            item.sku,
            item.name,
            item.category,
            item.onHand,
            item.reorderPoint,
            ...(showCost ? [item.unitCost] : []),
            item.location || '',
          ]),
        );
      } else if (dataset === 'activity-log') {
        const events = store.listActivityEvents(companyId, { limit: 500, viewer: viewerOf(req) });
        csv = toCsv(
          ['createdAt', 'actorName', 'entityType', 'entityId', 'action', 'summary'],
          events.map((event) => [
            event.createdAt.toISOString(),
            event.actorName || '',
            event.entityType,
            event.entityId,
            event.action,
            event.summary,
          ]),
        );
      }

      if (!csv) throw new HttpError(404, `Unsupported dataset "${dataset}"`);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    }),
  );

  app.get(
    '/companies/:companyId/finance/export/:dataset',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const { companyId, dataset } = req.params;
      const safeDate = new Date().toISOString().slice(0, 10);
      let filename = `finance-${dataset}-${safeDate}.csv`;
      let csv: string | undefined;
      const asOf = req.query.asOf ? new Date(String(req.query.asOf)) : new Date();
      const from = req.query.from ? new Date(String(req.query.from)) : undefined;
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      if (req.query.asOf && Number.isNaN(asOf.getTime())) {
        throw new HttpError(400, 'asOf must be a valid date.');
      }
      if (from && Number.isNaN(from.getTime())) {
        throw new HttpError(400, 'from must be a valid date.');
      }
      if (req.query.to && Number.isNaN(to.getTime())) {
        throw new HttpError(400, 'to must be a valid date.');
      }

      if (dataset === 'invoices') {
        const invoices = store.listInvoices(companyId);
        csv = toCsv(
          ['invoiceNumber', 'clientId', 'issueDate', 'dueDate', 'total', 'status', 'currency', 'taxRate'],
          invoices.map((invoice) => [
            invoice.invoiceNumber,
            invoice.clientId,
            invoice.issueDate.toISOString(),
            invoice.dueDate.toISOString(),
            invoice.total,
            invoice.status,
            invoice.currency || 'USD',
            invoice.taxRate ?? 0,
          ]),
        );
      } else if (dataset === 'vendor-bills') {
        const bills = store.listVendorBills(companyId);
        csv = toCsv(
          ['billNumber', 'referenceInvoiceNumber', 'vendorName', 'issueDate', 'dueDate', 'amount', 'status', 'paidAt'],
          bills.map((bill) => [
            bill.billNumber,
            bill.referenceInvoiceNumber || '',
            bill.vendorName,
            bill.issueDate.toISOString(),
            bill.dueDate.toISOString(),
            bill.amount,
            bill.status,
            bill.paidAt ? bill.paidAt.toISOString() : '',
          ]),
        );
      } else if (dataset === 'journal') {
        const entries = store.listJournalEntries(companyId, 500);
        csv = toCsv(
          ['entryId', 'entryDate', 'sourceType', 'sourceId', 'memo', 'lineId', 'accountId', 'description', 'debit', 'credit'],
          entries.flatMap((entry) =>
            entry.lines.map((line) => [
              entry.id,
              entry.entryDate.toISOString(),
              entry.sourceType,
              entry.sourceId || '',
              entry.memo || '',
              line.id,
              line.accountId,
              line.description || '',
              line.debit,
              line.credit,
            ]),
          ),
        );
      } else if (dataset === 'accounts') {
        const accounts = store.listLedgerAccounts(companyId);
        csv = toCsv(
          ['code', 'name', 'type', 'detailType', 'description', 'isActive', 'isSystem'],
          accounts.map((account) => [
            account.code,
            account.name,
            account.type,
            account.detailType || '',
            account.description || '',
            account.isActive === false ? 'false' : 'true',
            account.isSystem ? 'true' : 'false',
          ]),
        );
      } else if (dataset === 'aging') {
        filename = `finance-aging-${safeDate}.csv`;
        const receivables = store.getReceivablesAging(companyId, asOf);
        const payables = store.getPayablesAging(companyId, asOf);
        csv = toCsv(
          ['bucket', 'receivables', 'payables'],
          receivables.map((bucket) => [
            bucket.bucket,
            bucket.amount,
            payables.find((payable) => payable.bucket === bucket.bucket)?.amount || 0,
          ]),
        );
      } else if (dataset === 'trial-balance') {
        filename = `finance-trial-balance-${safeDate}.csv`;
        const report = store.getTrialBalance(companyId, asOf);
        csv = toCsv(
          ['asOf', 'code', 'name', 'type', 'debitTotal', 'creditTotal', 'debitBalance', 'creditBalance'],
          report.lines.map((line) => [
            report.asOf.toISOString(),
            line.code,
            line.name,
            line.type,
            line.debitTotal,
            line.creditTotal,
            line.debitBalance,
            line.creditBalance,
          ]),
        );
      } else if (dataset === 'profit-and-loss') {
        filename = `finance-profit-and-loss-${safeDate}.csv`;
        const report = store.getProfitAndLoss(companyId, from, to);
        csv = toCsv(
          ['from', 'to', 'section', 'code', 'name', 'amount'],
          [
            ...report.revenue.map((line) => [
              report.from.toISOString(),
              report.to.toISOString(),
              'Revenue',
              line.code,
              line.name,
              line.amount,
            ]),
            ...report.expenses.map((line) => [
              report.from.toISOString(),
              report.to.toISOString(),
              'Expense',
              line.code,
              line.name,
              line.amount,
            ]),
            [report.from.toISOString(), report.to.toISOString(), 'Total', 'Revenue', 'Total Revenue', report.totalRevenue],
            [report.from.toISOString(), report.to.toISOString(), 'Total', 'Expenses', 'Total Expenses', report.totalExpenses],
            [report.from.toISOString(), report.to.toISOString(), 'Total', 'Net', 'Net Income', report.netIncome],
          ],
        );
      }

      if (!csv) throw new HttpError(404, `Unsupported dataset "${dataset}"`);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    }),
  );

  app.post(
    '/seed',
    authMiddleware,
    handler((req, res) => {
      if (!allowSeedReset) {
        throw new HttpError(403, 'Seed reset is disabled in this environment.');
      }
      // Wipes every company: only the platform super admin.
      requireSuperAdmin(req);
      store.reset();
      res.json({ success: true });
    }),
  );

  registerHrRoutes(app, routeContext);
  registerWorkspaceRoutes(app, routeContext);
  registerPushRoutes(app, routeContext, push);
  // A notification's "Mark done" button: no session, a signed token re-checked on use.
  registerPushActionRoutes(app, {
    store,
    contactsLocked: (user, companyId) => academyEnforce && !user.isSuperAdmin && !store.isTrainingCompany(companyId)
      && store.isModuleEnabled(companyId, 'academy')
      && academyLockedModules(store, user).includes('contacts'),
  });

  // ─── Graceful record deletion ──────────────────────────────────────────────
  // Each route loads the record (404 if missing), checks the caller's role, then
  // delegates to a store method that blocks on dependents, cascades owned
  // children, or hard-deletes when safe. Dependency conflicts surface as 409.
  const deleteRoute = <T extends { companyId: string }>(
    path: string,
    load: (id: string) => T | undefined,
    remove: (id: string) => void,
    notFound: string,
    failed: string,
    options?: { anyMember?: boolean },
  ) => {
    app.delete(
      path,
      authMiddleware,
      handler((req, res) => {
        const existing = load(req.params.id);
        if (!existing) throw new HttpError(404, notFound);
        if (options?.anyMember) {
          requireCompanyAccess(req, existing.companyId);
        } else {
          requireCompanyRoles(req, existing.companyId, companyManagementRoles);
        }
        try {
          remove(req.params.id);
        } catch (error) {
          throw new HttpError(409, error instanceof Error ? error.message : failed);
        }
        res.status(204).end();
      }),
    );
  };

  deleteRoute('/invoices/:id', (id) => store.getInvoiceById(id), (id) => store.deleteInvoice(id), 'Invoice not found.', 'Could not delete invoice.');
  deleteRoute('/sales-orders/:id', (id) => store.getSalesOrderById(id), (id) => store.deleteSalesOrder(id), 'Sales order not found.', 'Could not delete sales order.');
  deleteRoute('/purchase-orders/:id', (id) => store.getPurchaseOrderById(id), (id) => store.deletePurchaseOrder(id), 'Purchase order not found.', 'Could not delete purchase order.');
  deleteRoute('/purchase-requisitions/:id', (id) => store.getPurchaseRequisitionById(id), (id) => store.deletePurchaseRequisition(id), 'Purchase requisition not found.', 'Could not delete purchase requisition.');
  deleteRoute('/expenses/:id', (id) => store.getExpenseById(id), (id) => store.deleteExpense(id), 'Expense not found.', 'Could not delete expense.');
  deleteRoute('/vendor-bills/:id', (id) => store.getVendorBillById(id), (id) => store.deleteVendorBill(id), 'Vendor bill not found.', 'Could not delete vendor bill.');
  deleteRoute('/credit-notes/:id', (id) => store.getCreditNoteById(id), (id) => store.deleteCreditNote(id), 'Credit note not found.', 'Could not delete credit note.');
  // Removing an item deletes it when nothing ever used it, and archives it
  // when records still name it. Stock on hand is written off only on request.
  app.delete(
    '/inventory-items/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInventoryItemById(req.params.id);
      if (!existing) throw new HttpError(404, 'Inventory item not found.');
      requireCompanyRoles(req, existing.companyId, companyManagementRoles);
      const writeOff = req.query.writeOff === '1' || req.query.writeOff === 'true';
      try {
        res.json(withActor(req, () => store.removeInventoryItem(existing.id, { writeOff })));
      } catch (error: any) {
        // Only the known refusals are a conflict; anything else is a real fault.
        if (error?.code === 'HAS_STOCK' || error?.code === 'IN_RECIPE') {
          res.status(409).json({ message: error.message, code: error.code });
          return;
        }
        throw error;
      }
    }),
  );

  app.put(
    '/inventory-items/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInventoryItemById(req.params.id);
      if (!existing) throw new HttpError(404, 'Inventory item not found.');
      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
      const body = asRecord(req.body, 'body');
      const preferredSupplierId = body.preferredSupplierId !== undefined ? optionalString(body.preferredSupplierId) ?? null : undefined;
      if (preferredSupplierId) ensureSupplierBelongsToCompany(preferredSupplierId, existing.companyId);
      const location = body.location !== undefined ? optionalString(body.location) ?? null : undefined;
      if (location) ensureActiveWarehouse(existing.companyId, location, 'location');
      const nullable = (value: unknown) => (value === undefined ? undefined : optionalString(value) ?? null);
      try {
        const updated = withActor(req, () => store.updateInventoryItem(existing.id, {
          sku: body.sku !== undefined ? requiredString(body.sku, 'sku', { min: 1 }) : undefined,
          barcode: nullable(body.barcode),
          name: body.name !== undefined ? requiredString(body.name, 'name', { min: 2 }) : undefined,
          ...parseNameSides(body),
          category: body.category !== undefined ? requiredString(body.category, 'category', { min: 2 }) : undefined,
          unit: body.unit !== undefined ? requiredString(body.unit, 'unit', { min: 1 }) : undefined,
          vatApplicable: optionalBoolean(body.vatApplicable),
          tracksInventory: optionalBoolean(body.tracksInventory),
          requiresQc: optionalBoolean(body.requiresQc),
          reorderPoint: body.reorderPoint !== undefined ? requiredNumber(body.reorderPoint, 'reorderPoint') : undefined,
          salePrice: body.salePrice === null || body.salePrice === '' ? null : optionalNumber(body.salePrice),
          preferredVendor: nullable(body.preferredVendor),
          preferredSupplierId,
          location,
          customFields: body.customFields !== undefined ? optionalCustomFields(body.customFields) : undefined,
        }));
        // Shared fields follow to the same item in other group companies the editor may edit.
        const linkedSkipped = updated ? followLinks(routeContext, req, 'item', updated, Object.keys(body)) : [];
        res.json({ ...maskFor(req, existing.companyId, 'item', updated), linkedSkipped });
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, error instanceof Error ? error.message : 'Could not update inventory item.');
      }
    }),
  );

  app.post(
    '/inventory-items/:id/restore',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getInventoryItemById(req.params.id);
      if (!existing) throw new HttpError(404, 'Inventory item not found.');
      requireCompanyRoles(req, existing.companyId, ['Admin', 'Manager']);
      res.json(maskFor(req, existing.companyId, 'item', withActor(req, () => store.restoreInventoryItem(existing.id))));
    }),
  );
  // Task deletion is scoped like task viewing: assignees (or a company
  // Manager/Admin/Accountant) may delete, but not an unrelated Employee who
  // cannot even see the task.
  app.delete(
    '/tasks/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = store.getTaskById(req.params.id);
      if (!existing) throw new HttpError(404, 'Task not found.');
      requireTaskViewAccess(req, existing);
      try {
        store.deleteTask(req.params.id);
      } catch (error) {
        throw new HttpError(409, error instanceof Error ? error.message : 'Could not delete task.');
      }
      res.status(204).end();
    }),
  );
  deleteRoute('/departments/:id', (id) => store.getDepartmentById(id), (id) => store.deleteDepartment(id), 'Department not found.', 'Could not delete department.');
  deleteRoute('/employees/:id', (id) => store.getEmployeeById(id), (id) => store.deleteEmployee(id), 'Employee not found.', 'Could not delete employee.');
  deleteRoute('/leave-types/:id', (id) => store.getLeaveTypeById(id), (id) => store.deleteLeaveType(id), 'Leave type not found.', 'Could not delete leave type.');
  deleteRoute('/leave-requests/:id', (id) => store.getLeaveRequestById(id), (id) => store.deleteLeaveRequest(id), 'Leave request not found.', 'Could not delete leave request.');

  registerPermissionRoutes({
    app,
    store,
    authMiddleware,
    handler,
    requireCompanyRoles,
    requireCompanyRule,
    permissionsEngine: engine,
    managementRoles: companyManagementRoles,
    logger,
  });

  const portalCompanyId = options.portalCompanyId ?? process.env.PORTAL_COMPANY_ID;
  const social = portalCompanyId ? options.social ?? socialFromEnv() : undefined;
  // Game collection from Meta: one pass at a time; a webhook during a pass waits for the next.
  let collecting: Promise<void> | null = null;
  const collectGamesNow = (): Promise<void> => {
    if (!social || !portalCompanyId || !store.getCompanyById(portalCompanyId)) return Promise.resolve();
    collecting ??= sweepGames(store, social.client, portalCompanyId)
      .catch((error) => logger.error('[games] collection failed', error))
      .finally(() => { collecting = null; });
    return collecting;
  };
  const likersFetcher = options.likersFetcher ?? likersFetcherFromEnv();
  // Live tracking: new posts on tracked accounts, likers paced to like speed. Every minute, one pass at a time.
  if (social && portalCompanyId && process.env.NODE_ENV !== 'test') {
    let tracking = false;
    setInterval(() => {
      if (tracking || !store.getCompanyById(portalCompanyId)) return;
      tracking = true;
      trackGames(store, social.client, likersFetcher, portalCompanyId)
        .catch((error) => logger.error('[games] tracking failed', error))
        .finally(() => { tracking = false; });
    }, 60 * 1000).unref?.();
  }
  // Portal alerts go out from the company's connected WhatsApp number and show in its WhatsApp inbox.
  const portalWhatsApp: WhatsAppSender = options.portalWhatsApp ?? (async (companyId, phone, text, contactId) => {
    // Green API or Meta's Cloud API, whichever the company connected.
    const sent = await sendWhatsappText(store, companyId, phone, text);
    store.createWhatsappMessage({
      companyId, instanceId: sent.instanceId, direction: 'outbound', externalId: sent.idMessage, chatId: sent.chatId, phone, contactId,
      type: 'text', body: text, status: 'sent', contextEntityType: 'portal_alert', actorName: 'Portal alerts', sentAt: new Date(),
    });
  });
  // The influencer directory: figures from Apify, checked every hour (refresh after a week, discovery monthly).
  const discoverScraper = options.discoverScraper === undefined ? discoverScraperFromEnv() : options.discoverScraper ?? undefined;
  const discoverCap = Number(process.env.DISCOVER_MONTHLY_RESULTS) > 0 ? Number(process.env.DISCOVER_MONTHLY_RESULTS) : 1800;
  /**
   * Fetches the Instagram profile (name, photo, followers) of influencers just
   * added or given an Instagram account, on the portal company, now. One fetch
   * at a time; a request made meanwhile runs right after. True when it started
   * or is queued, so the page knows to wait for the figures.
   */
  let newFetchBusy = false;
  let newFetchAgain = false;
  const fetchNewInfluencers = (companyId: string): boolean => {
    if (companyId !== portalCompanyId || !discoverScraper) return false;
    if (newFetchBusy) { newFetchAgain = true; return true; }
    newFetchBusy = true;
    void fetchNewRoster(store, discoverScraper, companyId, { monthlyCap: discoverCap })
      .then((run) => { if (run) logger.info(`[discover] ${run.kind} ${run.status}: ${run.message ?? ''}`); })
      .catch((error) => logger.error('[discover] new influencer fetch failed', error))
      .finally(() => {
        newFetchBusy = false;
        if (newFetchAgain) { newFetchAgain = false; fetchNewInfluencers(companyId); }
      });
    return true;
  };
  if (portalCompanyId && discoverScraper && process.env.NODE_ENV !== 'test') {
    if (store.getCompanyById(portalCompanyId)) store.discover.closeStaleRuns(portalCompanyId);
    let discovering = false;
    const tick = () => {
      if (discovering || !store.getCompanyById(portalCompanyId)) return;
      discovering = true;
      discoverTick(store, discoverScraper, portalCompanyId, { monthlyCap: discoverCap })
        .then((runs) => runs.forEach((r) => logger.info(`[discover] ${r.kind} ${r.status}: ${r.message ?? ''}`)))
        .catch((error) => logger.error('[discover] run failed', error))
        .finally(() => { discovering = false; });
    };
    setInterval(tick, 60 * 60 * 1000).unref?.();
    setTimeout(tick, 2 * 60 * 1000).unref?.();
  }

  // Add influencers by pasting profile links; on the portal company their Instagram figures are fetched straight away.
  app.post(
    '/companies/:companyId/influencers/quick-add',
    authMiddleware,
    handler((req, res) => {
      const { companyId } = req.params;
      requireCompanyRoles(req, companyId, ['Admin', 'Manager', 'Accountant'], 'influencers.create');
      const body = asRecord(req.body, 'body');
      if (typeof body.text !== 'string') throw new HttpError(400, 'Paste at least one profile link or @handle.');
      if (body.text.length > 20_000) throw new HttpError(400, 'That is too much text at once. Paste at most 100 lines.');
      const results = quickAddInfluencers(store, companyId, body.text, (input) => withActor(req, () => store.createContact(input)));
      let fetching = false;
      if (companyId === portalCompanyId && results.some((r) => r.status === 'created')) {
        // Accounts the directory already fetched write back now; the rest are fetched straight away.
        syncRoster(store, companyId);
        fetching = fetchNewInfluencers(companyId);
      }
      res.json({ results, fetching });
    }),
  );
  if (portalCompanyId && process.env.NODE_ENV !== 'test') {
    const portalBase = (audience: 'client' | 'influencer') =>
      (audience === 'client' ? process.env.PORTAL_CLIENT_URL || 'http://localhost:9003' : process.env.PORTAL_INFLUENCER_URL || 'http://localhost:9004').replace(/\/+$/, '');
    let alerting = false;
    setInterval(() => {
      if (alerting || !store.getCompanyById(portalCompanyId)) return;
      alerting = true;
      sweepPortalAlerts(store, portalWhatsApp, portalCompanyId, portalBase)
        .then((n) => { if (n > 0) logger.info(`[portal] ${n} WhatsApp alert(s) sent`); })
        .catch((error) => logger.error('[portal] alerts sweep failed', error))
        .finally(() => { alerting = false; });
    }, 5 * 60 * 1000).unref?.();
    // Phone notifications for portal users: every minute, each new event once.
    if (push) {
      let pushing = false;
      setInterval(() => {
        if (pushing || !store.getCompanyById(portalCompanyId)) return;
        pushing = true;
        sweepPortalPush(store, push.send, portalCompanyId)
          .then((n) => { if (n > 0) logger.info(`[portal] ${n} phone notification(s) sent`); })
          .catch((error) => logger.error('[portal] push sweep failed', error))
          .finally(() => { pushing = false; });
      }, 60 * 1000).unref?.();
    }
  }
  if (portalCompanyId) {
    if (!store.getCompanyById(portalCompanyId)) {
      logger.warn(`[portal] PORTAL_COMPANY_ID ${portalCompanyId} matches no company yet.`);
    }
    app.use(
      '/portal-api',
      createPortalRouter({
        push,
        portal: store.portal,
        companyId: portalCompanyId,
        getBranding: () => {
          const company = store.getCompanyById(portalCompanyId);
          return company
            ? { name: company.name, logoUrl: company.logoUrl, currency: companyCurrency(store, portalCompanyId) }
            : undefined;
        },
        getSubjectName: (contactId) => store.getContactById(contactId)?.name,
        enforceRateLimits: process.env.NODE_ENV === 'production',
        logger,
        catalogue: {
          listInfluencers: (companyId) => store.listContacts(companyId, 'Influencer'),
          getContact: (contactId) => store.getContactById(contactId),
          hiddenIds: (companyId) => store.catalogue.hiddenIds(companyId),
          isListed: (companyId, contactId) => store.catalogue.isListed(companyId, contactId),
          priceRange: (contactId) => store.catalogue.priceRange(contactId),
          pricingProfile: (contactId) => store.catalogue.getPricingProfile(contactId),
          currency: (companyId) => companyCurrency(store, companyId),
          verified: (contactId) => instagramFigures(store, portalCompanyId, contactId),
          photos: (companyId) => store.discover.rosterPhotos(companyId),
          photo: (contactId) => store.discover.photoForContact(portalCompanyId, contactId),
        },
        requestsStore: store,
        pdf: options.portalPdf ?? {
          invoice: (url, format, landscape) => renderInvoicePdf({ url, format, landscape }),
          html: renderHtmlPdf,
        },
        appPublicUrl: process.env.APP_PUBLIC_URL || 'http://localhost:3000',
        social,
      }),
    );
    if (social) app.use('/social', createSocialPublicRouter(store, { ...social, onSourcesDirty: () => void collectGamesNow() }));
    // Engagement games exist only for the portal company (see the G1 plan).
    app.use('/public-api', createPublicGamesRouter(store, portalCompanyId, { enforceRateLimits: process.env.NODE_ENV === 'production' }));
    app.use('/public-api', createPublicKitRouter(store, portalCompanyId, { enforceRateLimits: process.env.NODE_ENV === 'production' }));
    app.use('/public-api', createPublicJoinRouter(store, portalCompanyId, { enforceRateLimits: process.env.NODE_ENV === 'production' }));
    app.use(createGamesStaffRouter({
      store,
      companyId: portalCompanyId,
      authMiddleware: authMiddleware as unknown as RequestHandler,
      requireCompanyAccess: (req, companyId) => requireCompanyAccess(req as AuthedRequest, companyId),
      canManageGames: (req, companyId) => allowsRule(req as AuthedRequest, companyId, 'GAMES_MANAGE'),
      metaClient: social?.client,
      likersFetcher,
    }));
    app.use(createDiscoverStaffRouter({
      store,
      companyId: portalCompanyId,
      authMiddleware: authMiddleware as unknown as RequestHandler,
      requireCompanyAccess: (req, companyId) => requireCompanyAccess(req as AuthedRequest, companyId),
      canManage: (req, companyId) => allowsRule(req as AuthedRequest, companyId, 'DISCOVER_MANAGE'),
      createContact: (req, input) => withActor(req as AuthedRequest, () => store.createContact(input)),
      // Adding to the roster creates a contact, so it needs that permission as well as the directory rule.
      canCreateContacts: (req, companyId) => {
        const authed = req as AuthedRequest;
        if (!authed.user) return false;
        return allowsKey(authed, companyId, 'contacts.create', ['Admin', 'Manager', 'Employee', 'Accountant']);
      },
      scraper: discoverScraper,
      monthlyCap: discoverCap,
    }));
  }

  const portalHost = (audience: 'client' | 'influencer') =>
    (audience === 'client'
      ? process.env.PORTAL_CLIENT_URL || 'http://localhost:9003'
      : process.env.PORTAL_INFLUENCER_URL || 'http://localhost:9004'
    ).replace(/\/+$/, '');

  app.use(
    createPortalStaffRouter({
      store,
      authMiddleware: authMiddleware as unknown as RequestHandler,
      requireCompanyAccess: (req, companyId) => requireCompanyAccess(req as AuthedRequest, companyId),
      canManagePortal: (req, companyId) => allowsRule(req as AuthedRequest, companyId, 'PORTAL_ACCESS_MANAGE'),
      seesContact: (req, contact) => canSee(req as AuthedRequest, 'inbox', contact.companyId, contact.id),
      canReviewFlexi: (req, companyId) => allowsRule(req as AuthedRequest, companyId, 'FLEXI_REVIEW'),
      canManageFlexi: (req, companyId) => allowsRule(req as AuthedRequest, companyId, 'FLEXI_MANAGE'),
      inviteLink: (audience, token) => `${portalHost(audience)}/accept/${token}`,
      sendInvite: options.sendPortalInvite ?? sendPortalInviteEmail,
      maskFor: (req, companyId, entity, row) => maskFor(req as AuthedRequest, companyId, entity, row),
      requireFieldEdits: (req, companyId, entity, body, existing) => requireFieldEdits(req as AuthedRequest, companyId, entity, body, existing),
    }),
  );

  app.use(
    createConversationStaffRouter({
      store,
      authMiddleware: authMiddleware as unknown as RequestHandler,
      requireCompanyAccess: (req, companyId) => requireCompanyAccess(req as AuthedRequest, companyId),
      requireManager: (req, companyId) => requireCompanyRoles(req as AuthedRequest, companyId, ['Admin', 'Manager']),
      // A contact is visible by the inbox rule of authz/visible.ts (inbox.view's
      // scope; public contacts to anyone with the inbox).
      viewerFor: (req) => ({
        kind: 'staff',
        userId: (req as AuthedRequest).user!.id,
        sees: (contact) => canSee(req as AuthedRequest, 'inbox', contact.companyId, contact.id),
      }),
      portalCompanyId: options.portalCompanyId ?? process.env.PORTAL_COMPANY_ID,
      // The same rule evaluated for another user (assignees, mentions).
      contactVisibleTo: (userId, contact) => store.isVisibleTo(store.visibilityEffective(userId), 'inbox', contact.companyId, contact.id),
      // Conversations are part of contacts: the same gate as GET /companies/:companyId/contacts
      // (contacts:read) and PATCH /contacts/:id (contacts:write; every company role under legacy).
      // v2: inbox.view to read, inbox.send to write.
      canUseContacts: (req, companyId, access) => {
        const authed = req as AuthedRequest;
        if (!authed.user || !store.isModuleEnabled(companyId, 'contacts')) return false;
        return allowsKey(authed, companyId, access === 'read' ? 'inbox.view' : 'inbox.send', ['Admin', 'Manager', 'Employee', 'Accountant']);
      },
    }),
  );

  registerAcademyRoutes(app, {
    store,
    enforce: academyEnforce,
    authMiddleware: authMiddleware as unknown as RequestHandler,
    requireCompanyAccess: (req, companyId) => requireCompanyAccess(req as AuthedRequest, companyId),
    recordActivity: ({ companyId, actor, summary, metadata }) => store.createActivityEvent({
      companyId, entityType: 'contact', entityId: actor.id, action: 'academy_exemption',
      actorUserId: actor.id, actorName: actor.name, summary, metadata,
    }),
  });

  app.use((_req, _res, next) => {
    next(new HttpError(404, 'Route not found.'));
  });

  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (process.env.AUTHZ_DEBUG_FAIL && error instanceof HttpError && error.status >= 400) {
      // eslint-disable-next-line no-console
      console.error(`[fail] ${req.method} ${redactUrl(req.originalUrl)} -> ${error.status} ${error.message}`);
    }
    if (error instanceof HttpError) {
      return res.status(error.status).json({ message: error.message, ...(error.details ?? {}) });
    }
    if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.parse.failed') {
      return res.status(400).json({ message: 'The request body is not valid JSON.' });
    }
    if (
      error
      && typeof error === 'object'
      && 'type' in error
      && error.type === 'entity.too.large'
    ) {
      // The limit depends on the route (templates and attachments get larger
      // parsers), so name the one that actually applied instead of a fixed size.
      const limitBytes = Number((error as { limit?: number }).limit) || 0;
      const limitLabel = limitBytes > 0 ? `${Math.round(limitBytes / (1024 * 1024))} MB` : 'the limit';
      return res.status(413).json({
        message: `Request is too large for this endpoint (max ${limitLabel}). Try a smaller image or PDF.`,
      });
    }
    // The data layer refuses business-rule violations with a plain Error whose
    // message is written for the user ("This employee appears on payroll
    // runs…"). Answer those as a bad request with the message; anything else
    // (a TypeError, a database error) is a real fault and stays a 500.
    if (isDataRuleError(error)) {
      return res.status(400).json({ message: error.message });
    }
    logger.error(`Unhandled error for ${req.method} ${redactUrl(req.originalUrl)}`, error);
    res.status(500).json({ message: 'Internal server error.' });
  });

  return app;
}
