import { Pool } from "mysql2/promise";
import { selectQuery } from "../helpers/queryHelper";

export class MemberProfileModel {
  private db: Pool;

  constructor(dbPool: Pool) {
    this.db = dbPool;
  }

  async getFamilyRepresentatives(communityId?: number) {
    let query = `
      SELECT DISTINCT
        COALESCE(fam.family_sr_id, mp.family_sr_id) as family_sr_id,
        COALESCE(fam.family_uuid, mp.member_uuid) as family_uuid,
        COALESCE(fam.number_of_family_members, 1) as number_of_family_members,
        mp.member_id,
        mp.member_uuid,
        mp.phone_number, 
        mp.first_name, 
        mp.father_name, 
        mp.surname,
        mp.gender,
        mp.id_proof,
        mp.profile_photo,
        mp.date_of_birth,
        mp.current_resident
      FROM 
        tbl_member_profile mp
      LEFT JOIN tbl_families fam ON (fam.family_main_member_id = mp.member_id OR fam.family_sr_id = mp.family_sr_id)
      LEFT JOIN tbl_community_member_relation cmr ON mp.member_id = cmr.member_id
      WHERE 
        (mp.is_family_representative = 1 OR fam.family_main_member_id = mp.member_id)
    `;
    const params: any[] = [];
    if (communityId) {
      query += ` AND cmr.community_id = ?`;
      params.push(communityId);
    }
    return await selectQuery(this.db, query, params);
  }
}