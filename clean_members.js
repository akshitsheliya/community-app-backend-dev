/**
 * Database Cleanup Script
 * Keeps Rajesh Ramesh Patel (phone: 9999900001, member_id: 1, user_id: 1)
 * and safely removes all other member records, relations, and requests.
 * 
 * Usage:
 *   node clean_members.js
 */

const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
dotenv.config();

const isLocalHost = process.env.DB_HOST === 'localhost' || process.env.DB_HOST === '127.0.0.1';

async function cleanDatabase() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: !isLocalHost ? { minVersion: 'TLSv1.2', rejectUnauthorized: false } : undefined,
  });

  console.log(`Connected to database [${process.env.DB_NAME}] on [${process.env.DB_HOST}]...`);

  try {
    // 1. Fetch Rajesh's ID to be 100% sure
    const [rajeshRows] = await connection.query(
      'SELECT member_id, phone_number, first_name, surname, family_sr_id FROM tbl_member_profile WHERE phone_number = ?',
      ['9999900001']
    );

    if (rajeshRows.length === 0) {
      console.error('ERROR: Rajesh Ramesh Patel (9999900001) not found in database! Aborting to prevent data loss.');
      await connection.end();
      return;
    }

    const rajesh = rajeshRows[0];
    console.log(`Found target to preserve: [${rajesh.first_name} ${rajesh.surname}] | Member ID: ${rajesh.member_id} | Phone: ${rajesh.phone_number}`);

    // Begin Transaction
    await connection.beginTransaction();

    console.log('\n--- Cleaning child tables ---');

    // Remove child relations for everyone else
    const [rel] = await connection.query('DELETE FROM tbl_community_member_relation WHERE member_id != ?', [rajesh.member_id]);
    console.log(`Deleted ${rel.affectedRows} rows from tbl_community_member_relation`);

    const [abr] = await connection.query('DELETE FROM tbl_abroad_member WHERE member_id != ?', [rajesh.member_id]);
    console.log(`Deleted ${abr.affectedRows} rows from tbl_abroad_member`);

    const [don] = await connection.query('DELETE FROM tbl_donors WHERE member_id != ?', [rajesh.member_id]);
    console.log(`Deleted ${don.affectedRows} rows from tbl_donors`);

    const [notif] = await connection.query('DELETE FROM tbl_notifications WHERE member_id != ?', [rajesh.member_id]);
    console.log(`Deleted ${notif.affectedRows} rows from tbl_notifications`);

    const [marks] = await connection.query('DELETE FROM tbl_marksheets WHERE user_id != ?', [rajesh.member_id]);
    console.log(`Deleted ${marks.affectedRows} rows from tbl_marksheets`);

    const [delReq] = await connection.query('DELETE FROM tbl_delete_account_requests WHERE phone_number != ?', [rajesh.phone_number]);
    console.log(`Deleted ${delReq.affectedRows} rows from tbl_delete_account_requests`);

    console.log('\n--- Cleaning families & relationships ---');

    const [fReq] = await connection.query(
      'DELETE FROM tbl_family_join_requests WHERE requester_member_id != ? AND target_member_id != ?',
      [rajesh.member_id, rajesh.member_id]
    );
    console.log(`Deleted ${fReq.affectedRows} rows from tbl_family_join_requests`);

    const [fSug] = await connection.query('DELETE FROM tbl_family_match_suggestions');
    console.log(`Deleted ${fSug.affectedRows} rows from tbl_family_match_suggestions`);

    const [fRel] = await connection.query('DELETE FROM tbl_family_relationships');
    console.log(`Deleted ${fRel.affectedRows} rows from tbl_family_relationships`);

    const [fam] = await connection.query('DELETE FROM tbl_families WHERE family_sr_id != ?', [rajesh.family_sr_id]);
    console.log(`Deleted ${fam.affectedRows} rows from tbl_families`);

    await connection.query(
      'UPDATE tbl_families SET number_of_family_members = 1, family_main_member_id = ? WHERE family_sr_id = ?',
      [rajesh.member_id, rajesh.family_sr_id]
    );

    console.log('\n--- Cleaning member profiles & logins ---');

    const [members] = await connection.query(
      'DELETE FROM tbl_member_profile WHERE member_id != ? AND phone_number != ?',
      [rajesh.member_id, rajesh.phone_number]
    );
    console.log(`Deleted ${members.affectedRows} rows from tbl_member_profile`);

    const [logins] = await connection.query(
      'DELETE FROM tbl_logins WHERE phone_number != ? AND member_id != ?',
      [rajesh.phone_number, rajesh.member_id]
    );
    console.log(`Deleted ${logins.affectedRows} rows from tbl_logins`);

    await connection.commit();
    console.log('\n✅ Cleanup completed successfully! Only Rajesh Patel is retained.');

    // Print remaining members
    const [remaining] = await connection.query('SELECT member_id, first_name, surname, phone_number, family_sr_id FROM tbl_member_profile');
    console.log('\nRemaining member(s) in DB:');
    console.table(remaining);

  } catch (error) {
    await connection.rollback();
    console.error('\n❌ Error occurred during cleanup, transaction rolled back:', error.message);
  } finally {
    await connection.end();
  }
}

cleanDatabase();
