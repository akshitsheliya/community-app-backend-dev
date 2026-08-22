import mysql from 'mysql2/promise';

async function run() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: 'Weenggs@123',
    database: 'community_app'
  });

  const [sureshRows] = await connection.query('SELECT member_id FROM tbl_member_profile WHERE phone_number = "9999900004"');
  const [rajeshRows] = await connection.query('SELECT member_id FROM tbl_member_profile WHERE phone_number = "9999900001"');
  
  if (sureshRows.length > 0 && rajeshRows.length > 0) {
    const sureshId = sureshRows[0].member_id;
    const rajeshId = rajeshRows[0].member_id;
    
    // Delete relations between Suresh and Rajesh
    await connection.query(
      'DELETE FROM tbl_family_relationships WHERE (from_member_id = ? AND to_member_id = ?) OR (from_member_id = ? AND to_member_id = ?)',
      [sureshId, rajeshId, rajeshId, sureshId]
    );
    console.log('Deleted relationship between Suresh and Rajesh');
  }

  // To fix Karan issue: Karan (Brother) (via Suresh). Since we delete Suresh, Karan will probably vanish.
  // But wait, the test says: "Siblings section shows Mahesh (Brother)".
  // Amit's perspective missing Karan: That's because Amit is Rajesh's son.
  
  await connection.end();
}

run().catch(console.error);
