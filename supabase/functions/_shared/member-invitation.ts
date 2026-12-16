export interface ExistingInvitationMember {
  id: string
  email: string
  store_id: string
  deleted_at: string | null
}

export type ExistingInvitationMemberDecision =
  | { kind: "create" }
  | { kind: "add_membership"; member: ExistingInvitationMember }
  | { kind: "reactivate"; member: ExistingInvitationMember }
  | { kind: "already_active" }
  | { kind: "ambiguous" }

export function decideExistingInvitationMember(
  members: ExistingInvitationMember[],
  invitationStoreId: string,
): ExistingInvitationMemberDecision {
  if (members.length === 0) return { kind: "create" }

  const sameStoreMembers = members.filter((member) => member.store_id === invitationStoreId)
  if (sameStoreMembers.length > 1) return { kind: "ambiguous" }

  const sameStoreMember = sameStoreMembers[0]
  if (sameStoreMember) {
    if (!sameStoreMember.deleted_at) return { kind: "already_active" }
    return { kind: "reactivate", member: sameStoreMember }
  }

  // 已加入其他店家的同一 Auth 帳號，新增一筆店家成員關係即可。
  const uniqueUserIds = new Set(members.map((member) => member.id))
  if (uniqueUserIds.size === 1) {
    return { kind: "add_membership", member: members[0] }
  }
  return { kind: "ambiguous" }
}
