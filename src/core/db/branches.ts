import { dbClient } from './client';
import type { SqlRow, SqlValue } from './types';

export type BranchQueryFn = (sql: string, bind?: SqlValue[]) => Promise<SqlRow[]>;

export interface BranchRowLike {
  id: string;
  worldId: string;
  name: string;
  parentBranchId: string | null;
  forkDateOrder: number;
  status: string;
  summary: string;
  createdAt: number;
}

export interface BranchLineageNode extends BranchRowLike {
  effectiveCutoffOrder: number | null;
}

function mapBranchRow(row: SqlRow): BranchRowLike {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    name: String(row['name'] ?? ''),
    parentBranchId: typeof row['parent_branch_id'] === 'string' ? row['parent_branch_id'] : null,
    forkDateOrder: Number(row['fork_date_order'] ?? 0),
    status: String(row['status'] ?? 'canon'),
    summary: String(row['summary'] ?? ''),
    createdAt: Number(row['created_at'] ?? 0),
  };
}

/**
 * Builds an ancestor-to-target lineage chain for `targetBranchId`.
 * Each ancestor's `effectiveCutoffOrder` is the minimum `forkDateOrder` along the path
 * from that ancestor down to `targetBranchId`, while `targetBranchId` itself has `null`.
 */
export function buildBranchLineage(
  branches: readonly BranchRowLike[],
  targetBranchId: string,
): BranchLineageNode[] {
  const byId = new Map<string, BranchRowLike>();
  for (const b of branches) {
    byId.set(b.id, b);
  }

  const target = byId.get(targetBranchId);
  if (!target) return [];

  const chainReversed: BranchLineageNode[] = [];
  const visited = new Set<string>();
  let current: BranchRowLike | undefined = target;
  let runningCutoff: number | null = null;

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chainReversed.push({
      ...current,
      effectiveCutoffOrder: runningCutoff,
    });

    runningCutoff =
      runningCutoff === null
        ? current.forkDateOrder
        : Math.min(runningCutoff, current.forkDateOrder);

    current = current.parentBranchId ? byId.get(current.parentBranchId) : undefined;
  }

  return chainReversed.reverse();
}

export async function getBranchLineage(
  worldId: string,
  targetBranchId: string,
  queryFn: BranchQueryFn = (sql, bind) => dbClient.query(sql, bind),
): Promise<BranchLineageNode[]> {
  const rows = await queryFn('SELECT * FROM timeline_branches WHERE world_id = ?', [
    worldId,
  ]);
  return buildBranchLineage(rows.map(mapBranchRow), targetBranchId);
}

export async function getBranchLineageByBranchId(
  targetBranchId: string,
  queryFn: BranchQueryFn = (sql, bind) => dbClient.query(sql, bind),
): Promise<BranchLineageNode[]> {
  const rows = await queryFn(
    `SELECT * FROM timeline_branches
     WHERE world_id = (SELECT world_id FROM timeline_branches WHERE id = ? LIMIT 1)`,
    [targetBranchId],
  );
  return buildBranchLineage(rows.map(mapBranchRow), targetBranchId);
}

export function buildInPlaceholders(count: number): string {
  if (count <= 0) return '';
  return Array.from({ length: count }, () => '?').join(', ');
}

export function resolveRootId(
  id: string,
  overridesById: ReadonlyMap<string, string | null>,
): string {
  const visited = new Set<string>();
  let current = id;
  while (!visited.has(current)) {
    visited.add(current);
    const parent = overridesById.get(current);
    if (!parent) return current;
    current = parent;
  }
  return current;
}

export interface BranchedRowAccessors<T> {
  getId(row: T): string;
  getBranchId(row: T): string;
  getOverridesId(row: T): string | null;
  isDeleted(row: T): boolean;
  getOrderValue?(row: T): number | null;
}

/**
 * Resolves visible rows for a branch according to the Branch Query Rule:
 * - Reads ancestor rows up to `effectiveCutoffOrder` (when `getOrderValue` is provided and non-null)
 * - Applies child branch overrides and tombstones (`is_deleted = 1`) over ancestors
 * - Filters out soft-deleted winners
 */
export function resolveBranchedRows<T>(
  rows: readonly T[],
  lineage: readonly BranchLineageNode[],
  accessors: BranchedRowAccessors<T>,
): T[] {
  if (lineage.length === 0) return [];

  const lineageIds = new Set(lineage.map((n) => n.id));
  const overridesById = new Map<string, string | null>();
  const rowsByBranch = new Map<string, T[]>();

  for (const row of rows) {
    const id = accessors.getId(row);
    overridesById.set(id, accessors.getOverridesId(row));
    const branchId = accessors.getBranchId(row);
    if (!lineageIds.has(branchId)) continue;
    const list = rowsByBranch.get(branchId) ?? [];
    list.push(row);
    rowsByBranch.set(branchId, list);
  }

  const winners = new Map<string, T>();

  for (const node of lineage) {
    const branchRows = rowsByBranch.get(node.id) ?? [];
    for (const row of branchRows) {
      if (node.effectiveCutoffOrder !== null && accessors.getOrderValue) {
        const orderVal = accessors.getOrderValue(row);
        if (orderVal !== null && orderVal > node.effectiveCutoffOrder) {
          continue;
        }
      }
      const rootId = resolveRootId(accessors.getId(row), overridesById);
      winners.set(rootId, row);
    }
  }

  const resolved: T[] = [];
  for (const winner of winners.values()) {
    if (!accessors.isDeleted(winner)) {
      resolved.push(winner);
    }
  }
  return resolved;
}
