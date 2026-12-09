/**
 * Pure RBAC permission and feature-flag evaluator.
 * Supports role-based grants, wildcard `*` / `prefix:*` matching,
 * explicit allow/deny overrides, and plan feature flags.
 */

export interface PermissionPolicy {
  /** Assigned roles for the current subject or tenant membership. */
  roles?: readonly string[] | undefined;
  /** Role -> granted permission list mapping (supports `*` and `resource:*`). */
  rolePermissions?: Readonly<Record<string, readonly string[]>> | undefined;
  /** Explicit per-subject permission grants applied alongside role grants. */
  allow?: readonly string[] | undefined;
  /** Explicit per-subject denials; always take precedence over grants. */
  deny?: readonly string[] | undefined;
  /** Enabled plan or tenant feature flags (list of keys or boolean map). */
  features?: readonly string[] | Readonly<Record<string, boolean>> | undefined;
}

export interface PermissionEvaluator {
  can: (permission: string) => boolean;
  canAny: (permissions: readonly string[]) => boolean;
  canAll: (permissions: readonly string[]) => boolean;
  hasRole: (role: string) => boolean;
  hasFeature: (flag: string) => boolean;
  getGrantedPermissions: () => string[];
}

function matchesPermissionRule(rule: string, target: string): boolean {
  if (rule === "*") {
    return true;
  }
  if (rule === target) {
    return true;
  }
  if (rule.endsWith(":*")) {
    const prefix = rule.slice(0, -1);
    return target.startsWith(prefix);
  }
  return false;
}

function buildFeatureSet(
  features: PermissionPolicy["features"]
): Set<string> {
  const enabled = new Set<string>();
  if (!features) {
    return enabled;
  }
  if (Array.isArray(features)) {
    for (const flag of features) {
      if (typeof flag === "string" && flag.length > 0) {
        enabled.add(flag);
      }
    }
    return enabled;
  }
  for (const [flag, isEnabled] of Object.entries(features)) {
    if (isEnabled === true) {
      enabled.add(flag);
    }
  }
  return enabled;
}

export function createPermissionEvaluator(
  policy: PermissionPolicy = {}
): PermissionEvaluator {
  const roleSet = new Set(policy.roles ?? []);
  const rolePermissionsMap = new Map<string, readonly string[]>(
    Object.entries(policy.rolePermissions ?? {})
  );
  const denyRules = [...(policy.deny ?? [])];
  const featureSet = buildFeatureSet(policy.features);

  const grantedSet = new Set<string>();
  for (const role of roleSet) {
    const perms = rolePermissionsMap.get(role);
    if (perms) {
      for (const perm of perms) {
        grantedSet.add(perm);
      }
    }
  }
  for (const perm of policy.allow ?? []) {
    grantedSet.add(perm);
  }

  const grantRules = Array.from(grantedSet);

  const can = (permission: string): boolean => {
    if (!permission) {
      return false;
    }
    if (denyRules.some((rule) => matchesPermissionRule(rule, permission))) {
      return false;
    }
    return grantRules.some((rule) => matchesPermissionRule(rule, permission));
  };

  const canAny = (permissions: readonly string[]): boolean => {
    return permissions.some((permission) => can(permission));
  };

  const canAll = (permissions: readonly string[]): boolean => {
    return permissions.every((permission) => can(permission));
  };

  const hasRole = (role: string): boolean => roleSet.has(role);

  const hasFeature = (flag: string): boolean => {
    if (!flag) {
      return false;
    }
    return featureSet.has("*") || featureSet.has(flag);
  };

  const getGrantedPermissions = (): string[] => {
    return grantRules.filter(
      (rule) => !denyRules.some((denyRule) => matchesPermissionRule(denyRule, rule))
    );
  };

  return {
    can,
    canAny,
    canAll,
    hasRole,
    hasFeature,
    getGrantedPermissions,
  };
}
