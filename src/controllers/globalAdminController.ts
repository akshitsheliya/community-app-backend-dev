import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";
import { dbPool } from "../config/db";
import { sendResponse } from "../helpers/responseHelper";
import { validateRequest } from "../helpers/requestHelper";

const JWT_SECRET = process.env.JWT_SECRET || "default_secret";

// In-memory active session events store for instant forced switch/removal polling
interface SessionEvent {
  id: string;
  member_id: number;
  type: "forced_switch" | "forced_removal" | "community_copied";
  source_community_id?: number;
  target_community_id?: number;
  target_community_name?: string;
  target_community_uuid?: string;
  reason?: string;
  created_at: number;
}

const sessionEventsStore: SessionEvent[] = [];

export const addSessionEvent = (event: Omit<SessionEvent, "id" | "created_at">) => {
  const newEvent: SessionEvent = {
    ...event,
    id: uuidv4(),
    created_at: Date.now(),
  };
  sessionEventsStore.push(newEvent);
  return newEvent;
};

export const getMemberSessionEvents = (member_id: number) => {
  return sessionEventsStore.filter((e) => e.member_id === member_id);
};

export const clearMemberSessionEvent = (eventId: string) => {
  const idx = sessionEventsStore.findIndex((e) => e.id === eventId);
  if (idx !== -1) {
    sessionEventsStore.splice(idx, 1);
  }
};

/**
 * 1. Global Admin Login
 */
export const globalAdminLogin = async (req: Request, res: Response) => {
  try {
    const { phone_number, otp } = req.body;
    const validation = validateRequest(req.body, ["phone_number"]);
    if (!validation.success) {
      return sendResponse(res, 400, false, validation.message!);
    }

    // Default global admin is 9999900001 (Rajesh Patel) or any marked is_community_admin
    const [rows]: any = await dbPool.query(
      `SELECT l.user_id, l.member_id, l.phone_number, mp.first_name, mp.surname, mp.is_community_admin
       FROM tbl_logins l
       LEFT JOIN tbl_member_profile mp ON l.member_id = mp.member_id
       WHERE l.phone_number = ?`,
      [phone_number]
    );

    if (!rows || rows.length === 0) {
      // If user doesn't exist yet but is 9999900001, allow global admin login
      if (phone_number === "9999900001") {
        const token = jwt.sign(
          { phone_number, is_global_admin: true, name: "Rajesh Patel (Global Admin)" },
          JWT_SECRET,
          { expiresIn: "9999y" }
        );
        return sendResponse(res, 200, true, "Global Admin Login Successful", {
          token,
          user: {
            phone_number,
            first_name: "Rajesh",
            surname: "Patel",
            is_global_admin: true,
          },
        });
      }
      return sendResponse(res, 400, false, "Invalid phone number for Global Admin");
    }

    const user = rows[0];
    const isGlobalAdmin = phone_number === "9999900001" || user.is_community_admin === 1;

    if (!isGlobalAdmin) {
      return sendResponse(res, 403, false, "Access denied. Only Global Admin can login here.");
    }

    const token = jwt.sign(
      {
        user_id: user.user_id,
        member_id: user.member_id,
        phone_number: user.phone_number,
        is_global_admin: true,
        name: `${user.first_name || 'Rajesh'} ${user.surname || 'Patel'}`,
      },
      JWT_SECRET,
      { expiresIn: "9999y" }
    );

    return sendResponse(res, 200, true, "Global Admin Login Successful", {
      token,
      user: {
        user_id: user.user_id,
        member_id: user.member_id,
        phone_number: user.phone_number,
        first_name: user.first_name || "Rajesh",
        surname: user.surname || "Patel",
        is_global_admin: true,
      },
    });
  } catch (error: any) {
    console.error("globalAdminLogin Error:", error);
    return sendResponse(res, 500, false, "Failed to authenticate Global Admin");
  }
};

/**
 * 2. Get Global Overview (Communities, Pending Approvals, All Users)
 */
export const getGlobalOverview = async (req: Request, res: Response) => {
  try {
    let communities: any[] = [];
    let pendingRequests: any[] = [];
    let allMembers: any[] = [];

    // Ensure Main Admin (9999900001) is auto-approved across all communities
    try {
      await dbPool.query(
        `UPDATE tbl_community_member_relation cmr
         JOIN tbl_member_profile mp ON cmr.member_id = mp.member_id
         SET cmr.is_approved = 1, cmr.is_login_active = 1
         WHERE mp.phone_number = '9999900001'`
      );
    } catch (e) {}

    // Fetch all communities
    try {
      const [resCom]: any = await dbPool.query(
        `SELECT c.community_id, c.community_uuid, c.community_name, c.community_number,
                COUNT(cmr.member_id) as total_members
         FROM tbl_community c
         LEFT JOIN tbl_community_member_relation cmr ON c.community_id = cmr.community_id AND cmr.is_approved = 1
         GROUP BY c.community_id, c.community_uuid, c.community_name, c.community_number
         ORDER BY c.community_number ASC`
      );
      communities = resCom || [];
    } catch (e: any) {
      console.error("Communities query error:", e.message);
    }

    // Fetch pending registration requests across all communities
    try {
      const [resPending]: any = await dbPool.query(
        `SELECT cmr.community_member_relation_id, cmr.community_id, cmr.member_id, cmr.is_approved, cmr.added_on,
                c.community_name, c.community_number, c.community_uuid,
                mp.first_name, mp.surname, mp.father_name, mp.phone_number, mp.current_resident as village
         FROM tbl_community_member_relation cmr
         JOIN tbl_community c ON cmr.community_id = c.community_id
         JOIN tbl_member_profile mp ON cmr.member_id = mp.member_id
         WHERE cmr.is_approved = 0
         ORDER BY cmr.added_on DESC`
      );
      pendingRequests = resPending || [];
    } catch (e: any) {
      console.error("Pending requests query error:", e.message);
    }

    // Fetch all active members grouped with their community memberships
    try {
      const [resMembers]: any = await dbPool.query(
        `SELECT mp.member_id, mp.first_name, mp.surname, mp.father_name, mp.phone_number, mp.current_resident as village, mp.is_community_admin,
                cmr.community_id, cmr.is_approved, cmr.is_login_active,
                c.community_name, c.community_number, c.community_uuid
         FROM tbl_member_profile mp
         JOIN tbl_community_member_relation cmr ON mp.member_id = cmr.member_id
         JOIN tbl_community c ON cmr.community_id = c.community_id
         WHERE cmr.is_approved != 0
         ORDER BY mp.first_name ASC`
      );
      allMembers = resMembers || [];
    } catch (e: any) {
      console.error("Members query error:", e.message);
    }

    return sendResponse(res, 200, true, "Global Overview Data Fetched", {
      communities,
      pendingRequests,
      allMembers,
    });
  } catch (error: any) {
    console.error("getGlobalOverview Error:", error);
    return sendResponse(res, 500, false, "Failed to fetch global overview data");
  }
};

/**
 * 3. Approve / Reject Pending User Registration Globally
 */
export const handleUserApprovalGlobal = async (req: Request, res: Response) => {
  try {
    const { member_id, community_id, action, reason } = req.body;
    const validation = validateRequest(req.body, ["member_id", "community_id", "action"]);
    if (!validation.success) {
      return sendResponse(res, 400, false, validation.message!);
    }

    const isApproved = action === "approve" ? 1 : -1;
    const rejectReason = action === "reject" ? (reason || "Registration rejected by Global Admin") : null;

    await dbPool.query(
      `UPDATE tbl_community_member_relation
       SET is_approved = ?, reject_reason = ?, updated_on = NOW()
       WHERE member_id = ? AND community_id = ?`,
      [isApproved, rejectReason, member_id, community_id]
    );

    if (action === "reject") {
      addSessionEvent({
        member_id,
        type: "forced_removal",
        source_community_id: community_id,
        reason: rejectReason || "Registration rejected",
      });
    }

    return sendResponse(
      res,
      200,
      true,
      `User ${action === "approve" ? "Approved" : "Rejected"} Successfully`
    );
  } catch (error: any) {
    console.error("handleUserApprovalGlobal Error:", error);
    return sendResponse(res, 500, false, "Failed to update user approval status");
  }
};

/**
 * 4. Copy User to Another Community
 */
export const copyUserToCommunity = async (req: Request, res: Response) => {
  try {
    const { member_id, target_community_id } = req.body;
    const validation = validateRequest(req.body, ["member_id", "target_community_id"]);
    if (!validation.success) {
      return sendResponse(res, 400, false, validation.message!);
    }

    // Check if target community exists
    const [commRows]: any = await dbPool.query(
      `SELECT community_name FROM tbl_community WHERE community_id = ?`,
      [target_community_id]
    );
    if (!commRows || commRows.length === 0) {
      return sendResponse(res, 400, false, "Target community not found");
    }
    const targetCommName = commRows[0].community_name;

    // Check if relation already exists
    const [existing]: any = await dbPool.query(
      `SELECT is_approved FROM tbl_community_member_relation WHERE member_id = ? AND community_id = ?`,
      [member_id, target_community_id]
    );

    if (existing && existing.length > 0) {
      if (existing[0].is_approved === 1) {
        return sendResponse(res, 400, false, `User is already a member of ${targetCommName}`);
      } else {
        // Re-approve relation
        await dbPool.query(
          `UPDATE tbl_community_member_relation SET is_approved = 1, is_login_active = 1 WHERE member_id = ? AND community_id = ?`,
          [member_id, target_community_id]
        );
      }
    } else {
      // Get next family number
      const [famNumRow]: any = await dbPool.query(
        `SELECT IFNULL(MAX(family_number), 0) + 1 as next_family_number FROM tbl_community_member_relation WHERE community_id = ?`,
        [target_community_id]
      );
      const nextFamilyNumber = famNumRow[0]?.next_family_number || 1;

      // Get family_sr_id from existing relation
      const [oldFam]: any = await dbPool.query(
        `SELECT family_sr_id FROM tbl_community_member_relation WHERE member_id = ? AND family_sr_id IS NOT NULL LIMIT 1`,
        [member_id]
      );
      const family_sr_id = oldFam && oldFam.length > 0 ? oldFam[0].family_sr_id : null;

      await dbPool.query(
        `INSERT INTO tbl_community_member_relation
         (community_member_relation_id, community_id, member_id, family_sr_id, family_number, is_login_active, is_approved)
         VALUES (?, ?, ?, ?, ?, 1, 1)`,
        [uuidv4(), target_community_id, member_id, family_sr_id, nextFamilyNumber]
      );
    }

    // Sync family relationships to target community if related members are also present in target community
    try {
      const [existingRels]: any = await dbPool.query(
        `SELECT fr.* FROM tbl_family_relationships fr
         JOIN tbl_community_member_relation cmr 
           ON fr.to_member_id = cmr.member_id 
           AND cmr.community_id = ? 
           AND cmr.is_approved = 1
         WHERE fr.from_member_id = ? AND fr.is_active = 1`,
        [target_community_id, member_id]
      );

      for (const r of existingRels) {
        const [alreadyInTarget]: any = await dbPool.query(
          `SELECT relationship_id FROM tbl_family_relationships
           WHERE from_member_id = ? AND to_member_id = ? AND community_id = ?`,
          [r.from_member_id, r.to_member_id, target_community_id]
        );
        if (alreadyInTarget.length === 0) {
          await dbPool.query(
            `INSERT INTO tbl_family_relationships
             (relationship_uuid, from_member_id, to_member_id, relationship_label, inverse_label,
              community_id, added_by_member_id, is_verified, is_active, source)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
            [uuidv4(), r.from_member_id, r.to_member_id, r.relationship_label, r.inverse_label,
             target_community_id, r.added_by_member_id, r.source || 'global_admin']
          );
        }
      }
    } catch (relSyncErr) {
      console.warn("Relationship sync warning on copy:", relSyncErr);
    }

    // Add session event notification for copy
    addSessionEvent({
      member_id,
      type: "community_copied",
      target_community_id,
      target_community_name: targetCommName,
    });

    return sendResponse(res, 200, true, `User copied to ${targetCommName} successfully`);
  } catch (error: any) {
    console.error("copyUserToCommunity Error:", error);
    return sendResponse(res, 500, false, "Failed to copy user to community");
  }
};

/**
 * 5. Move User from Source Community to Target Community
 */
export const moveUserCommunity = async (req: Request, res: Response) => {
  try {
    const { member_id, source_community_id, target_community_id } = req.body;
    const validation = validateRequest(req.body, ["member_id", "source_community_id", "target_community_id"]);
    if (!validation.success) {
      return sendResponse(res, 400, false, validation.message!);
    }

    const [targetCommRows]: any = await dbPool.query(
      `SELECT community_name, community_uuid FROM tbl_community WHERE community_id = ?`,
      [target_community_id]
    );
    if (!targetCommRows || targetCommRows.length === 0) {
      return sendResponse(res, 400, false, "Target community not found");
    }
    const targetCommName = targetCommRows[0].community_name;
    const targetCommUuid = targetCommRows[0].community_uuid;

    // Delete relation from source community
    await dbPool.query(
      `DELETE FROM tbl_community_member_relation WHERE member_id = ? AND community_id = ?`,
      [member_id, source_community_id]
    );

    // Also update family relationships community_id if moved
    await dbPool.query(
      `UPDATE tbl_family_relationships 
       SET community_id = ? 
       WHERE (from_member_id = ? OR to_member_id = ?) AND community_id = ?`,
      [target_community_id, member_id, member_id, source_community_id]
    );

    // Insert relation for target community if not exists
    const [existingTarget]: any = await dbPool.query(
      `SELECT community_member_relation_id FROM tbl_community_member_relation WHERE member_id = ? AND community_id = ?`,
      [member_id, target_community_id]
    );

    if (!existingTarget || existingTarget.length === 0) {
      const [famNumRow]: any = await dbPool.query(
        `SELECT IFNULL(MAX(family_number), 0) + 1 as next_family_number FROM tbl_community_member_relation WHERE community_id = ?`,
        [target_community_id]
      );
      const nextFamilyNumber = famNumRow[0]?.next_family_number || 1;

      await dbPool.query(
        `INSERT INTO tbl_community_member_relation
         (community_member_relation_id, community_id, member_id, family_number, is_login_active, is_approved)
         VALUES (?, ?, ?, ?, 1, 1)`,
        [uuidv4(), target_community_id, member_id, nextFamilyNumber]
      );
    } else {
      await dbPool.query(
        `UPDATE tbl_community_member_relation SET is_approved = 1, is_login_active = 1 WHERE member_id = ? AND community_id = ?`,
        [member_id, target_community_id]
      );
    }

    // Add session event for forced switch modal popup
    addSessionEvent({
      member_id,
      type: "forced_switch",
      source_community_id,
      target_community_id,
      target_community_name: targetCommName,
      target_community_uuid: targetCommUuid,
    });

    return sendResponse(res, 200, true, `User moved to ${targetCommName} successfully`);
  } catch (error: any) {
    console.error("moveUserCommunity Error:", error);
    return sendResponse(res, 500, false, "Failed to move user community");
  }
};

/**
 * 6. Remove User from Community (With Notice / Reason)
 */
export const removeUserFromCommunity = async (req: Request, res: Response) => {
  try {
    const { member_id, community_id, reason } = req.body;
    const validation = validateRequest(req.body, ["member_id", "community_id", "reason"]);
    if (!validation.success) {
      return sendResponse(res, 400, false, "Removal reason is required");
    }

    // Set is_approved = -1 (Removed/Banned) and record reject_reason
    await dbPool.query(
      `UPDATE tbl_community_member_relation
       SET is_approved = -1, is_login_active = 0, reject_reason = ?, updated_on = NOW()
       WHERE member_id = ? AND community_id = ?`,
      [reason, member_id, community_id]
    );

    // Add session event for forced removal popup
    addSessionEvent({
      member_id,
      type: "forced_removal",
      source_community_id: community_id,
      reason,
    });

    return sendResponse(res, 200, true, "User removed from community successfully");
  } catch (error: any) {
    console.error("removeUserFromCommunity Error:", error);
    return sendResponse(res, 500, false, "Failed to remove user from community");
  }
};

/**
 * 7. Active User Session Status Check (Polling)
 */
export const getUserSessionStatus = async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return sendResponse(res, 401, false, "Unauthorized");
    }
    const token = authHeader.split(" ")[1];
    let decoded: any;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (e) {
      return sendResponse(res, 401, false, "Invalid Token");
    }

    const { member_id, phone_number, community_uuid } = decoded;

    let currentMemberId = member_id;
    if (!currentMemberId && phone_number) {
      const [rows]: any = await dbPool.query(
        `SELECT member_id FROM tbl_logins WHERE phone_number = ?`,
        [phone_number]
      );
      if (rows && rows.length > 0) {
        currentMemberId = rows[0].member_id;
      }
    }

    if (!currentMemberId) {
      return sendResponse(res, 200, true, "Session Active", { status: "active", events: [] });
    }

    // Check database if user's relation in current community is removed/banned
    if (community_uuid) {
      const [relRows]: any = await dbPool.query(
        `SELECT cmr.is_approved, cmr.reject_reason
         FROM tbl_community_member_relation cmr
         JOIN tbl_community c ON cmr.community_id = c.community_id
         WHERE cmr.member_id = ? AND c.community_uuid = ?`,
        [currentMemberId, community_uuid]
      );

      if (relRows && relRows.length > 0 && relRows[0].is_approved === -1) {
        return sendResponse(res, 200, true, "User Removed", {
          status: "removed",
          reason: relRows[0].reject_reason || "Removed by Global Admin",
        });
      }
    }

    // Check in-memory pending session events
    const events = getMemberSessionEvents(currentMemberId);

    return sendResponse(res, 200, true, "Session Status Fetched", {
      status: "active",
      events,
    });
  } catch (error: any) {
    console.error("getUserSessionStatus Error:", error);
    return sendResponse(res, 500, false, "Failed to fetch session status");
  }
};

/**
 * 8. Acknowledge Switch Community
 */
export const acknowledgeSwitch = async (req: Request, res: Response) => {
  try {
    const { event_id, target_community_uuid } = req.body;
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return sendResponse(res, 401, false, "Unauthorized");
    }

    const token = authHeader.split(" ")[1];
    const decoded: any = jwt.verify(token, JWT_SECRET);

    if (event_id) {
      clearMemberSessionEvent(event_id);
    }

    // Get target community details
    const [commRows]: any = await dbPool.query(
      `SELECT community_id, community_name, community_number, community_uuid FROM tbl_community WHERE community_uuid = ?`,
      [target_community_uuid]
    );

    if (!commRows || commRows.length === 0) {
      return sendResponse(res, 400, false, "Target community not found");
    }

    const targetComm = commRows[0];

    // Issue new token with target community_uuid
    const newToken = jwt.sign(
      {
        user_id: decoded.user_id,
        member_id: decoded.member_id,
        phone_number: decoded.phone_number,
        community_uuid: targetComm.community_uuid,
      },
      JWT_SECRET,
      { expiresIn: "9999y" }
    );

    return sendResponse(res, 200, true, "Switched community successfully", {
      token: newToken,
      community: targetComm,
    });
  } catch (error: any) {
    console.error("acknowledgeSwitch Error:", error);
    return sendResponse(res, 500, false, "Failed to acknowledge switch");
  }
};
