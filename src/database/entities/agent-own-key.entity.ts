import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AgentEntity } from './agent.entity.js';
import { CustomerEntity } from './customer.entity.js';

/**
 * A public key that an agent holds itself and proved by signing a challenge. Studio never holds the private key. At most
 * one key of each type is in use per agent (`replacedAt` unset); a key, once registered, is never registered again, by
 * this agent or any other.
 */
@Entity('agentOwnKey')
@Index('IDX_agentOwnKey_agentId', ['agent'])
@Index('IDX_agentOwnKey_customerId', ['customer'])
@Index('UQ_agentOwnKey_thumbprint', ['thumbprint'], { unique: true })
@Index('UQ_agentOwnKey_didKey', ['didKey'], { unique: true })
@Index('UQ_agentOwnKey_agentId_keyType_current', ['agent', 'keyType'], { unique: true, where: '"replacedAt" IS NULL' })
export class AgentOwnKeyEntity {
	@PrimaryGeneratedColumn('uuid')
	id!: string;

	@ManyToOne(() => CustomerEntity, (customer) => customer.customerId, { nullable: false, onDelete: 'CASCADE' })
	@JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_agentOwnKey_customerId' })
	customer!: CustomerEntity;

	@ManyToOne(() => AgentEntity, (agent) => agent.agentId, { nullable: false, onDelete: 'CASCADE' })
	@JoinColumn({ name: 'agentId', foreignKeyConstraintName: 'FK_agentOwnKey_agentId' })
	agent!: AgentEntity;

	/** `Ed25519` or `P-256`. */
	@Column({ type: 'varchar', length: 16, nullable: false })
	keyType!: string;

	/** The public JWK, required members only. */
	@Column({ type: 'jsonb', nullable: false })
	publicKeyJwk!: Record<string, unknown>;

	/** RFC 7638 SHA-256 thumbprint. */
	@Column({ type: 'varchar', length: 64, nullable: false })
	thumbprint!: string;

	/** The key as a did:key. An Ed25519 one is the subject of the agent's KYA-OS delegations. */
	@Column({ type: 'text', nullable: true })
	didKey?: string;

	@Column({ type: 'timestamptz', nullable: false })
	provedAt!: Date;

	@Column({ type: 'timestamptz', nullable: true })
	replacedAt?: Date;

	@CreateDateColumn({ type: 'timestamptz' })
	createdAt!: Date;
}
