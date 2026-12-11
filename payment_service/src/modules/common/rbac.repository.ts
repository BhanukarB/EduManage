import { Injectable } from '@nestjs/common';
import { Database } from './database';

export interface RoleAssignment {
  roleId: string;
  name: string;
  roleType: number;
  orgId: string | null;
  branchId: string | null;
}

export interface ReminderRecipient {
  userId: string;
  role: 'student' | 'guardian';
  email: string | null;
  name: string;
}

@Injectable()
export class RbacRepository {
  constructor(private readonly db: Database) {}

  async getActiveAssignments(userId: string): Promise<RoleAssignment[]> {
    const rows = await this.db
      .knex('public.user_roles_table as ur')
      .join('public.roles_table as r', 'r.id', 'ur.role_id')
      .select<
        {
          roleId: string;
          name: string;
          roleType: number;
          orgId: string | null;
          branchId: string | null;
        }[]
      >(
        'ur.role_id as roleId',
        'r.role_name as name',
        'r.role_type as roleType',
        'ur.org_id as orgId',
        'ur.branch_id as branchId',
      )
      .where('ur.user_id', userId)
      .andWhere('ur.is_active', true)
      .andWhere('ur.is_deleted', false);

    return rows;
  }

  async getRolePermissionNames(roleId: string): Promise<string[]> {
    const rows = await this.db
      .knex('public.role_permissions_table as rp')
      .join('public.permissions_table as p', 'p.id', 'rp.permission_id')
      .select<{ permission: string }[]>('p.permission')
      .where('rp.role_id', roleId);

    return rows.map((row) => row.permission);
  }

  async branchBelongsToOrg(branchId: string, orgId: string): Promise<boolean> {
    const row = await this.db
      .knex('public.branches')
      .select<{ id: string }>('id')
      .where({ id: branchId, org_id: orgId, status: 1 })
      .first();
    return Boolean(row);
  }

  async sessionBelongsToOrg(
    sessionId: string,
    orgId: string,
  ): Promise<boolean> {
    const row = await this.db
      .knex('public.academic_sessions_table')
      .select<{ id: string }>('id')
      .where({ id: sessionId, org_id: orgId, status: 1 })
      .first();
    return Boolean(row);
  }

  async classBelongsToOrg(classId: string, orgId: string): Promise<boolean> {
    const row = await this.db
      .knex('public.classes')
      .select<{ id: string }>('id')
      .where({ id: classId, org_id: orgId, status: 1 })
      .first();
    return Boolean(row);
  }

  async isStudentInScope(
    studentId: string,
    orgId: string,
    branchId: string,
    academicSessionId: string,
  ): Promise<boolean> {
    const row = await this.db
      .knex('public.organisation_student_table')
      .select<{ id: string }>('id')
      .where({
        user_id: studentId,
        org_id: orgId,
        branch_id: branchId,
        academic_session_id: academicSessionId,
        status: 1,
      })
      .first();
    return Boolean(row);
  }

  async getGuardianStudentIds(guardianUserId: string): Promise<string[]> {
    const rows = await this.db
      .knex('public.student_guardian_table')
      .select<{ student_user_id: string }[]>('student_user_id')
      .where({ guardian_user_id: guardianUserId });

    return rows.map((row) => row.student_user_id);
  }

  async getStudentNames(studentIds: string[]): Promise<Map<string, string>> {
    if (studentIds.length === 0) return new Map();
    const rows = await this.db
      .knex('public.users_table')
      .select<
        {
          id: string;
          first_name: string | null;
          middle_name: string | null;
          last_name: string | null;
        }[]
      >('id', 'first_name', 'middle_name', 'last_name')
      .whereIn('id', studentIds);

    const map = new Map<string, string>();
    for (const row of rows) {
      const name = [row.first_name, row.middle_name, row.last_name]
        .filter((part): part is string => Boolean(part && part.trim()))
        .join(' ')
        .trim();
      map.set(row.id, name || 'Student');
    }
    return map;
  }

  async getOrganisationName(orgId: string): Promise<string> {
    const row = await this.db
      .knex('public.organisations')
      .select<{ name: string }>('name')
      .where({ id: orgId })
      .first();
    return row?.name ?? 'Institute';
  }

  async getReminderRecipients(studentId: string): Promise<ReminderRecipient[]> {
    const guardianRows = await this.db
      .knex('public.student_guardian_table')
      .select<{ guardian_user_id: string }[]>('guardian_user_id')
      .where({ student_user_id: studentId });

    const guardianIds = guardianRows.map((row) => row.guardian_user_id);
    const allIds = Array.from(new Set([studentId, ...guardianIds]));

    const users = await this.db
      .knex('public.users_table')
      .select<
        {
          id: string;
          first_name: string | null;
          last_name: string | null;
          email_id: string | null;
        }[]
      >('id', 'first_name', 'last_name', 'email_id')
      .whereIn('id', allIds);

    return users.map((u) => ({
      userId: u.id,
      role: u.id === studentId ? 'student' : 'guardian',
      email: u.email_id,
      name:
        [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || 'User',
    }));
  }
}
