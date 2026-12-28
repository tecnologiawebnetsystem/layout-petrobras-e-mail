import { mapRoleToUserType } from "./cav4-config"

describe("mapRoleToUserType", () => {
  it.each(["admin", "ADMIN"])("reconhece o papel legado %s como auditor", (role) => {
    expect(mapRoleToUserType(role)).toBe("auditor")
  })

  it("preserva o mapeamento de outros papéis", () => {
    expect(mapRoleToUserType("auditor")).toBe("auditor")
    expect(mapRoleToUserType("supervisor")).toBe("supervisor")
    expect(mapRoleToUserType("external")).toBe("external")
    expect(mapRoleToUserType("internal")).toBe("internal")
  })
})
