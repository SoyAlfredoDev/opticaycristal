import "server-only";
import type { PoolClient } from "pg";
import { clientPool, clientTable as t } from "./db";

export async function findReferrer(code: string) {
  const result = await clientPool().query<{ id: string }>(
    `SELECT id FROM ${t("oc_client_user")} WHERE referral_code = $1`, [code],
  );
  return result.rows[0]?.id ?? null;
}

export async function availableReferralBalance(userId: string, db: Pick<PoolClient, "query"> = clientPool()) {
  const result = await db.query<{ balance: string }>(
    `SELECT balance FROM ${t("oc_client_referral_wallets")} WHERE user_id = $1`, [userId],
  );
  return Math.max(0, Number(result.rows[0]?.balance ?? 0));
}

export async function spendReferralBalance(db: PoolClient, userId: string, saleId: string, amount: number, actor: string) {
  await db.query(`INSERT INTO ${t("oc_client_referral_redemptions")}(user_id,sale_id,amount) VALUES($1,$2,$3)`, [userId,saleId,amount]);
  await db.query(`INSERT INTO ${t("oc_client_referral_movements")}(user_id,sale_id,kind,amount,balance_delta,actor)
    VALUES($1,$2,'spent',$3,-($3::integer),$4)`, [userId,saleId,amount,actor]);
}

export type ReferralMovement = {
  id: number; kind: "pending" | "available" | "reopened" | "reversed" | "spent" | "restored";
  amount: number; createdAt: string; saleControl?: string | null;
};

export async function getReferralSummary(userId: string, staffView = false) {
  const control = staffView ? `, (SELECT control_number FROM ${t("oc_client_sale_controls")} WHERE sale_id = m.sale_id) AS "saleControl"` : "";
  const { rows: [row] } = await clientPool().query<{
    code: string; balance: string | number; pending: string | number; movements: ReferralMovement[];
  }>(`SELECT u.referral_code AS code, COALESCE(w.balance, 0) AS balance,
    COALESCE((SELECT sum(r.amount) FROM ${t("oc_client_referral_rewards")} r
      WHERE r.referrer_id = u.id AND r.state = 'pending'), 0) AS pending,
    COALESCE((SELECT jsonb_agg(to_jsonb(history) ORDER BY history.id DESC) FROM (
      SELECT m.id, m.kind, m.amount, m.created_at AS "createdAt" ${control}
      FROM ${t("oc_client_referral_movements")} m WHERE m.user_id = u.id ORDER BY m.id DESC LIMIT 50
    ) history), '[]'::jsonb) AS movements
    FROM ${t("oc_client_user")} u LEFT JOIN ${t("oc_client_referral_wallets")} w ON w.user_id = u.id WHERE u.id = $1`,
  [userId]);
  if (!row) return null;
  return {
    code: row.code,
    available: Math.max(0, Number(row.balance)),
    pending: Number(row.pending),
    toOffset: Math.max(0, -Number(row.balance)),
    movements: row.movements,
  };
}
