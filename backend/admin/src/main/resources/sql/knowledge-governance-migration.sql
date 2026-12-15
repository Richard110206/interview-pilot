-- Apply once to an existing installation, before starting the new application.
-- Unattributed legacy documents stay PRIVATE until the local bootstrap assigns custody.
ALTER TABLE admin_permission ADD COLUMN is_reviewer TINYINT NOT NULL DEFAULT 0;
CREATE TABLE knowledge_library (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 owner_id BIGINT NULL,
 name VARCHAR(100) NOT NULL,
 active_name VARCHAR(100) NULL,
 description VARCHAR(500) NOT NULL DEFAULT '',
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 del_flag TINYINT NOT NULL DEFAULT 0,
 KEY idx_library_owner(owner_id, del_flag),
 UNIQUE KEY uk_library_name(owner_id,active_name)
);
INSERT INTO knowledge_library(id,owner_id,name,description) VALUES(1,NULL,'系统知识库','经审核发布的共享面试资料');
ALTER TABLE knowledge_document
 ADD COLUMN owner_id BIGINT NULL,
 ADD COLUMN library_id BIGINT NOT NULL DEFAULT 1,
 ADD COLUMN visibility VARCHAR(16) NOT NULL DEFAULT 'PRIVATE',
 ADD COLUMN review_status VARCHAR(16) NOT NULL DEFAULT 'NONE',
 ADD COLUMN review_note VARCHAR(500) NOT NULL DEFAULT '',
 ADD COLUMN reviewed_by BIGINT NULL,
 ADD COLUMN reviewed_at DATETIME NULL,
 ADD COLUMN submitted_at DATETIME NULL,
 ADD COLUMN public_document_id BIGINT NULL,
 ADD COLUMN source_document_id BIGINT NULL,
 ADD COLUMN content_hash CHAR(64) NULL,
 ADD COLUMN active_hash CHAR(64) NULL,
 ADD COLUMN dedup_scope VARCHAR(80) NULL,
 ADD COLUMN cleaning_summary VARCHAR(500) NOT NULL DEFAULT '',
 ADD COLUMN index_status VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN',
 ADD COLUMN version INT NOT NULL DEFAULT 0,
 ADD UNIQUE KEY uk_knowledge_dedup(dedup_scope,active_hash),
 ADD KEY idx_knowledge_access(visibility,owner_id,library_id,del_flag),
 ADD KEY idx_knowledge_review(review_status,del_flag);
ALTER TABLE knowledge_document ALTER COLUMN visibility SET DEFAULT 'PRIVATE';
CREATE TABLE knowledge_review_event (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 document_id BIGINT NOT NULL,
 actor_id BIGINT NOT NULL,
 action VARCHAR(16) NOT NULL,
 note VARCHAR(500) NOT NULL DEFAULT '',
 public_document_id BIGINT NULL,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY idx_review_document(document_id,create_time)
);
