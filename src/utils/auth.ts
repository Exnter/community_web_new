/**
 * Malody backend permission groups (verified against live `/api/player/info` `group_list`):
 *   1: User        2: Admin       3: Publisher   4: Died
 *   5: Editor      6: Artist      7: Architect   8: Assistant
 *   9: Organizer  10: Hide       11: Sponsor
 */
export const hasGroup = (groups: number[] | undefined, targets: number[]) => {
  if (!groups || !groups.length) return false
  return targets.some((id) => groups.includes(id))
}

/** Super admin only (Group 2: Admin). Backend superuser endpoints still perform final server checks. */
export const isAdmin = (groups?: number[]) => hasGroup(groups, [2])
/** Chart publishers (Group 2: Admin, Group 3: Publisher). */
export const isPublisher = (groups?: number[]) => hasGroup(groups, [2, 3])
/** Wiki editors & maintainers (Group 2/3/5/8/9). */
export const isEditor = (groups?: number[]) => hasGroup(groups, [2, 3, 5, 8, 9])
/** Chart review assistants & above (Group 2/3/8). */
export const isAssistant = (groups?: number[]) => hasGroup(groups, [2, 3, 8])
/** Community / organization members (`is_commu`: Group 2 Admin, 3 Publisher, 8 Assistant, 9 Organizer). */
export const isOrgMember = (groups?: number[]) => hasGroup(groups, [2, 3, 8, 9])

export type ChartPermissionInput = {
  isLoggedIn: boolean
  sessionUid?: number
  groups?: number[]
  info?: {
    uid?: number
    type?: number
    isSelf?: boolean
    isAss?: boolean
    isPub?: boolean
    canHide?: boolean
  }
  page?: {
    chartUid?: number
    chartType?: number
    canDel?: boolean
    canMerge?: boolean
    isAdmin?: boolean
  }
}

export type ChartPermissions = {
  isCreator: boolean
  canEdit: boolean
  canDelete: boolean
  canMerge: boolean
  canPromote: boolean
  canManageRanking: boolean
  hasPubRole: boolean
  canEditType: boolean
  canEditHide: boolean
  canEditCreator: boolean
  metaLocked: boolean
}

/**
 * Resolve chart edit/delete/management permissions by combining:
 * 1) Real backend flags from `/community/chart/info?meta=1` (`isSelf`, `isAss`, `isPub`, `canHide`)
 * 2) Authoritative server delete/admin flags from `/community/chart/page` (`canDel`, `isAdmin`)
 * 3) Authenticated session UID ownership & group roles (`Assistant`, `Publisher`, `Organizer`, `Admin`)
 */
export const resolveChartPermissions = ({
  isLoggedIn,
  sessionUid,
  groups,
  info,
  page,
}: ChartPermissionInput): ChartPermissions => {
  const chartOwnerUid = info?.uid ?? page?.chartUid
  const chartType = info?.type ?? page?.chartType

  const isCreator = Boolean(
    isLoggedIn &&
      (info?.isSelf === true ||
        (typeof sessionUid === 'number' &&
          sessionUid > 1 &&
          typeof chartOwnerUid === 'number' &&
          chartOwnerUid === sessionUid)),
  )

  const hasPubRole = Boolean(isLoggedIn && (isPublisher(groups) || info?.isPub === true))
  const canEditType = Boolean(
    isLoggedIn && (isAssistant(groups) || info?.isAss === true || info?.isPub === true),
  )
  const canEditHide = Boolean(isLoggedIn && (isOrgMember(groups) || info?.canHide === true))
  const canEditCreator = canEditHide
  const hasStaffEditRole = Boolean(canEditType || canEditHide)

  const canEdit = Boolean(isLoggedIn && (isCreator || hasStaffEditRole))
  const canPromote = Boolean(isCreator && chartType !== 2)
  const canManageRanking = Boolean(isLoggedIn && (hasPubRole || page?.isAdmin === true))

  // Strictly trust the backend `/community/chart/page` `canDel` flag so every role
  // permitted by the actual API gets Delete and unauthorized roles never see a broken button.
  const canDelete = Boolean(isLoggedIn && page?.canDel === true)

  // Strictly trust the backend `/community/chart/page` `canMerge` flag so chart
  // moving stays aligned with backend role rules.
  const canMerge = Boolean(isLoggedIn && page?.canMerge === true)

  const metaLocked = chartType === 2 && !hasStaffEditRole

  return {
    isCreator,
    canEdit,
    canDelete,
    canMerge,
    canPromote,
    canManageRanking,
    hasPubRole,
    canEditType,
    canEditHide,
    canEditCreator,
    metaLocked,
  }
}
