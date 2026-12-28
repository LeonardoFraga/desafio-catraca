export type Role = 'organizer' | 'participant'

export interface User {
  id: number
  name: string
  email: string
  role: Role
}
