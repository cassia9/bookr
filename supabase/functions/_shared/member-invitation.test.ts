import { decideExistingInvitationMember } from "./member-invitation.ts"

function assertEquals<T>(actual: T, expected: T) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`,
    )
  }
}

const deletedMember = {
  id: "50000000-0000-4000-8000-000000000001",
  email: "member@example.test",
  store_id: "60000000-0000-4000-8000-000000000001",
  deleted_at: "2026-11-05T00:00:00.000Z",
}

Deno.test("沒有既有成員時建立新帳號", () => {
  assertEquals(
    decideExistingInvitationMember([], deletedMember.store_id),
    { kind: "create" },
  )
})

Deno.test("同店已刪除成員會重新啟用", () => {
  assertEquals(
    decideExistingInvitationMember([deletedMember], deletedMember.store_id),
    { kind: "reactivate", member: deletedMember },
  )
})

Deno.test("同店有效成員不會被邀請流程覆蓋", () => {
  assertEquals(
    decideExistingInvitationMember(
      [{ ...deletedMember, deleted_at: null }],
      deletedMember.store_id,
    ),
    { kind: "already_active" },
  )
})

Deno.test("不同店家的既有帳號會新增店家成員關係", () => {
  assertEquals(
    decideExistingInvitationMember(
      [deletedMember],
      "60000000-0000-4000-8000-000000000002",
    ),
    { kind: "add_membership", member: deletedMember },
  )
})

Deno.test("同一帳號已有多店家資料時仍可加入新店家", () => {
  assertEquals(
    decideExistingInvitationMember(
      [deletedMember, {
        ...deletedMember,
        store_id: "60000000-0000-4000-8000-000000000002",
      }],
      "60000000-0000-4000-8000-000000000003",
    ),
    { kind: "add_membership", member: deletedMember },
  )
})

Deno.test("同信箱但不同 Auth 帳號時停止處理", () => {
  assertEquals(
    decideExistingInvitationMember(
      [deletedMember, {
        ...deletedMember,
        id: "50000000-0000-4000-8000-000000000002",
        store_id: "60000000-0000-4000-8000-000000000002",
      }],
      "60000000-0000-4000-8000-000000000003",
    ),
    { kind: "ambiguous" },
  )
})
