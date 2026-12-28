import { hashPassword } from '../src/auth/password.ts'
import type { Db } from './pool.ts'

const accounts = [
  { name: 'Organizador A', email: 'org.a@catraca.test', password: 'organizador-a', role: 'organizer' },
  { name: 'Organizador B', email: 'org.b@catraca.test', password: 'organizador-b', role: 'organizer' },
  { name: 'Participante', email: 'participante@catraca.test', password: 'participante-1', role: 'participant' },
]

export async function seed(db: Db): Promise<void> {
  for (const { name, email, password, role } of accounts) {
    await db.query(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE
       SET name = excluded.name, password_hash = excluded.password_hash, role = excluded.role`,
      [name, email, await hashPassword(password), role],
    )
  }
}
