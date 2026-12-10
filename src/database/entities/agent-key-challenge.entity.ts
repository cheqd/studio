import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AgentEntity } from './agent.entity.js';
import { CustomerEntity } from './customer.entity.js';

/** A single-use challenge an agent signs to prove it holds a key. Its id is the proof's `nonce`. */
@Entity('agentKeyChallenge')
@Index('IDX_agentKeyChallenge_agentId', ['agent'])
export class AgentKeyChallengeEntity {
	@PrimaryGeneratedColumn('uuid')
	id!: string;

	@ManyToOne(() => CustomerEntity, (customer) => customer.customerId, { nullable: false, onDelete: 'CASCADE' })
	@JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_agentKeyChallenge_customerId' })
	customer!: CustomerEntity;

	@ManyToOne(() => AgentEntity, (agent) => agent.agentId, { nullable: false, onDelete: 'CASCADE' })
	@JoinColumn({ name: 'agentId', foreignKeyConstraintName: 'FK_agentKeyChallenge_agentId' })
	agent!: AgentEntity;

	@Column({ type: 'varchar', length: 16, nullable: false })
	keyType!: string;

	/** `register` or `replace`. */
	@Column({ type: 'varchar', length: 16, nullable: false })
	purpose!: string;

	@Column({ type: 'timestamptz', nullable: false })
	expiresAt!: Date;

	@Column({ type: 'timestamptz', nullable: true })
	usedAt?: Date;

	@CreateDateColumn({ type: 'timestamptz' })
	createdAt!: Date;
}
