import type { Pool, RowDataPacket } from "mysql2/promise";

export interface OnboardingCase {
  id: number;
  fixtureKey: string;
  payload: unknown;
}

export async function listCases(pool: Pool): Promise<OnboardingCase[]> {
  const [rows] = await pool.query<(RowDataPacket & OnboardingCase)[]>(
    "SELECT id, fixture_key AS fixtureKey, payload FROM cases ORDER BY id",
  );
  return rows;
}

export async function findCase(pool: Pool, caseId: number): Promise<OnboardingCase | undefined> {
  const [rows] = await pool.execute<(RowDataPacket & OnboardingCase)[]>(
    "SELECT id, fixture_key AS fixtureKey, payload FROM cases WHERE id = ?",
    [caseId],
  );
  return rows[0];
}
