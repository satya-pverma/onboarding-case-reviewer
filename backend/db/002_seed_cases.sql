INSERT INTO cases (fixture_key, payload)
VALUES
  ('clean', JSON_OBJECT(
    'applicant', JSON_OBJECT('fullName', 'Avery Example', 'address', '10 Sample Lane'),
    'documents', JSON_ARRAY(
      JSON_OBJECT('type', 'IDENTITY', 'fullName', 'Avery Example', 'expiresOn', '2099-12-31'),
      JSON_OBJECT('type', 'PROOF_OF_ADDRESS', 'fullName', 'Avery Example', 'address', '10 Sample Lane', 'expiresOn', '2099-12-31')
    ),
    'riskFlags', JSON_ARRAY()
  )),
  ('expired_address_document', JSON_OBJECT(
    'applicant', JSON_OBJECT('fullName', 'Jordan Example', 'address', '20 Sample Lane'),
    'documents', JSON_ARRAY(
      JSON_OBJECT('type', 'IDENTITY', 'fullName', 'Jordan Example', 'expiresOn', '2099-12-31'),
      JSON_OBJECT('type', 'PROOF_OF_ADDRESS', 'fullName', 'Jordan Example', 'address', '20 Sample Lane', 'expiresOn', '2000-01-01')
    ),
    'riskFlags', JSON_ARRAY()
  )),
  ('confirmed_disqualifying_flag', JSON_OBJECT(
    'applicant', JSON_OBJECT('fullName', 'Morgan Example', 'address', '30 Sample Lane'),
    'documents', JSON_ARRAY(
      JSON_OBJECT('type', 'IDENTITY', 'fullName', 'Morgan Example', 'expiresOn', '2099-12-31'),
      JSON_OBJECT('type', 'PROOF_OF_ADDRESS', 'fullName', 'Morgan Example', 'address', '30 Sample Lane', 'expiresOn', '2099-12-31')
    ),
    'riskFlags', JSON_ARRAY(JSON_OBJECT('code', 'SYNTHETIC_DISQUALIFIER', 'confirmed', CAST('true' AS JSON)))
  ))
ON DUPLICATE KEY UPDATE id = cases.id;
