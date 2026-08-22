# Lab Equipment & Task Management System — Project Analysis

> **Prepared for client review** | July 2026

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Technology Stack](#2-technology-stack)
3. [System Architecture](#3-system-architecture)
4. [Data Models & Schema](#4-data-models--schema)
5. [API Endpoints (Complete Reference)](#5-api-endpoints-complete-reference)
6. [Role-Based Access Control (RBAC)](#6-role-based-access-control-rbac)
7. [User Flows by Role](#7-user-flows-by-role)
8. [Frontend Screens & Navigation](#8-frontend-screens--navigation)
9. [Feature Inventory](#9-feature-inventory)
10. [Security Implementation](#10-security-implementation)
11. [Testing Coverage](#11-testing-coverage)
12. [Environment & Configuration](#12-environment--configuration)
13. [Seed Data](#13-seed-data)
14. [Future Enhancements](#14-future-enhancements)

---

## 1. Project Overview

A full-stack mobile application for managing laboratory equipment inventory and task assignments in a research or clinical lab environment. The system supports **three user roles** with distinct permissions, enabling equipment tracking, maintenance logging, task assignment with due dates and priorities, file attachments, comments, activity feeds, and push notifications.

### Core Problem Solved

- Replace paper-based or spreadsheet-based lab equipment tracking with a digital system
- Streamline task assignment from supervisors to lab workers
- Provide real-time visibility into equipment status, maintenance history, and task progress
- Enforce accountability with role-based access and audit trails

---

## 2. Technology Stack

### Backend

| Component | Technology | Version |
|-----------|-----------|---------|
| Runtime | Node.js | v24 |
| Framework | Express.js | v4.21 |
| Database | MongoDB (with replica set) | via Mongoose v9.7 |
| Authentication | JWT (jsonwebtoken) + bcryptjs | — |
| Security | Helmet, express-rate-limit, CORS | — |
| Performance | compression (gzip) | — |
| Testing | Jest + Supertest | v29 |
| Test Database | mongodb-memory-server | — |

### Frontend

| Component | Technology | Version |
|-----------|-----------|---------|
| Framework | React Native (Expo) | Expo SDK 57 / RN 0.86 |
| Navigation | React Navigation (native-stack) | v6 |
| HTTP Client | Axios | v1.7 |
| Animations | Lottie (lottie-react-native) | v7.3 |
| Icons | @expo/vector-icons (Ionicons) | — |
| Storage | AsyncStorage | — |
| Testing | Jest + React Native Testing Library | — |

### Infrastructure

| Component | Detail |
|-----------|--------|
| Database Server | Docker container (mongo:latest) |
| Replica Set | `rs0` — enables MongoDB transactions |
| Ports | Backend: 5000, MongoDB: 27017 |

---

## 3. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Mobile App (Expo / RN)                    │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────────┐  │
│  │  Auth    │  │Equipment │  │  Tasks   │  │ Dashboard  │  │
│  │ Screens  │  │  Screen  │  │  Screen  │  │  Screens   │  │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └─────┬──────┘  │
│       └──────────────┴─────────────┴──────────────┘         │
│                        │ Axios                              │
│                  ┌─────┴──────┐                              │
│                  │  API Layer  │  (Interceptors: JWT, 401)  │
│                  └─────┬──────┘                              │
└────────────────────────┼────────────────────────────────────┘
                         │ HTTP / JSON
┌────────────────────────┼────────────────────────────────────┐
│              Express.js REST API (Port 5000)                 │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────────┐  │
│  │  Auth    │  │  Users   │  │Equipment │  │   Tasks    │  │
│  │ Routes   │  │  Routes  │  │  Routes  │  │   Routes   │  │
│  └──────────┘  └──────────┘  └──────────┘  └────────────┘  │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐                   │
│  │Dashboard │  │Attachmnt │  │Notificat │                   │
│  │ Routes   │  │ Routes   │  │ Routes   │                   │
│  └──────────┘  └──────────┘  └──────────┘                   │
│                        │                                    │
│              ┌─────────┴──────────┐                          │
│              │  Auth Middleware    │  (JWT verify + RBAC)    │
│              └─────────┬──────────┘                          │
└────────────────────────┼────────────────────────────────────┘
                         │
              ┌──────────┴──────────┐
              │    MongoDB (rs0)     │
              │   Docker Container  │
              └─────────────────────┘
```

### Key Design Decisions

- **MongoDB with replica set**: Required for transactions used in race-conditional equipment assignment/return operations
- **JWT with 7-day expiry**: Refresh token support included; auto-logout on 401
- **Atomic `findOneAndUpdate`** for task status changes (optimistic locking via status field filter) — avoids transaction overhead
- **Soft-delete for equipment**: Setting `status: 'retired'` preserves audit trail
- **Virtual field `is_overdue`**: Computed at query time on tasks (not stored)

---

## 4. Data Models & Schema

### 4.1 User

| Field | Type | Required | Unique | Default | Notes |
|-------|------|----------|--------|---------|-------|
| `name` | String | ✅ | — | — | Trimmed |
| `email` | String | ✅ | ✅ | — | Lowercased, trimmed |
| `password` | String | ✅ | — | — | bcrypt hashed |
| `role` | String (enum) | — | — | `worker` | `admin` / `task_assigner` / `worker` |
| `is_active` | Boolean | — | — | `true` | Deactivated users cannot log in |
| `is_email_verified` | Boolean | — | — | `false` | Email verification flag |
| `createdAt` | Date | — | — | Auto | via timestamps |
| `updatedAt` | Date | — | — | Auto | via timestamps |

### 4.2 Equipment

| Field | Type | Required | Unique | Default | Notes |
|-------|------|----------|--------|---------|-------|
| `name` | String | ✅ | — | — | — |
| `description` | String | — | — | `''` | — |
| `serial_no` | String | ✅ | ✅ | — | Unique serial number |
| `status` | String (enum) | — | — | `available` | `available` / `assigned` / `under_maintenance` / `retired` |
| `condition` | String (enum) | — | — | `good` | `good` / `fair` / `damaged` |
| `assigned_to` | ObjectId (ref: User) | — | — | `null` | Current assignee |
| `assigned_date` | Date | — | — | `null` | — |
| `returned_date` | Date | — | — | `null` | — |
| `expected_return_date` | Date | — | — | `null` | — |
| `created_by` | ObjectId (ref: User) | — | — | — | — |

### 4.3 EquipmentHistory (Audit Log)

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `equipment_id` | ObjectId (ref: Equipment) | ✅ | — |
| `action` | String (enum) | ✅ | `assigned` / `returned` |
| `user_id` | ObjectId (ref: User) | — | The worker involved |
| `performed_by` | ObjectId (ref: User) | ✅ | Who performed the action |

### 4.4 Task

| Field | Type | Required | Default | Notes |
|-------|------|----------|---------|-------|
| `title` | String | ✅ | — | — |
| `description` | String | — | `''` | — |
| `status` | String (enum) | — | `pending` | `pending` / `in_progress` / `completed` |
| `priority` | String (enum) | — | `medium` | `low` / `medium` / `high` / `urgent` |
| `due_date` | Date | — | `null` | Used for `is_overdue` virtual |
| `start_date` | Date | — | `null` | — |
| `assigned_by` | ObjectId (ref: User) | ✅ | — | Creator/assigner |
| `assigned_to` | ObjectId (ref: User) | ✅ | — | Must be a worker role user |
| `completed_at` | Date | — | `null` | Set when status → `completed` |
| **`is_overdue`** | **Virtual** | — | — | `true` if past `due_date` and not completed |

### 4.5 TaskAssignee (Multi-Assignee Join Table)

| Field | Type | Required | Unique Constraint |
|-------|------|----------|-------------------|
| `task_id` | ObjectId (ref: Task) | ✅ | Compound unique: (task_id, user_id) |
| `user_id` | ObjectId (ref: User) | ✅ | Compound unique: (task_id, user_id) |

### 4.6 Comment

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `task_id` | ObjectId (ref: Task) | ✅ | — |
| `content` | String | ✅ | Trimmed |
| `created_by` | ObjectId (ref: User) | ✅ | — |
| Index | — | — | `{ task_id: 1, createdAt: -1 }` |

### 4.7 Attachment

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `file_name` | String | ✅ | — |
| `file_type` | String | ✅ | MIME type |
| `file_url` | String | — | Default `''` |
| `file_size` | Number | — | Default `0` |
| `context_type` | String (enum) | ✅ | `task` / `equipment` / `user` |
| `context_id` | ObjectId | ✅ | Polymorphic reference |
| `uploaded_by` | ObjectId (ref: User) | ✅ | — |
| `upload_completed` | Boolean | — | Default `false` |

### 4.8 Notification

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `user_id` | ObjectId (ref: User) | ✅ | Recipient |
| `type` | String (enum) | ✅ | See 9 types below |
| `title` | String | ✅ | — |
| `message` | String | — | — |
| `reference_type` | String (enum) | — | `task` / `equipment` |
| `reference_id` | ObjectId | — | Polymorphic reference |
| `is_read` | Boolean | — | Default `false` |

**Notification types**: `task_assigned`, `task_due_soon`, `task_overdue`, `task_completed`, `equipment_assigned`, `equipment_due_for_return`, `equipment_maintenance_due`, `comment_added`, `attachment_added`

### 4.9 ActivityLog

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `reference_type` | String (enum) | ✅ | `task` / `equipment` / `user` |
| `reference_id` | ObjectId | ✅ | — |
| `action` | String | ✅ | Free-text action description |
| `description` | String | — | — |
| `performed_by` | ObjectId (ref: User) | ✅ | — |
| Index | — | — | `{ reference_type: 1, reference_id: 1, createdAt: -1 }` |

### 4.10 MaintenanceRecord

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `equipment_id` | ObjectId (ref: Equipment) | ✅ | — |
| `description` | String | ✅ | — |
| `cost` | Number | — | Nullable |
| `performed_by` | ObjectId (ref: User) | — | — |
| `date` | Date | — | Defaults to `Date.now` |
| Index | — | — | `{ equipment_id: 1, date: -1 }` |

---

## 5. API Endpoints (Complete Reference)

### 5.1 Authentication (`/api/auth`)

| Method | Path | Auth | Body | Response | Errors |
|--------|------|------|------|----------|--------|
| `POST` | `/register` | Public | `name`, `email`, `password`, `role?` | `201` — token + user | 400, 500 |
| `POST` | `/login` | Public | `email`, `password` | `200` — token + user | 400, 401, 403 |
| `POST` | `/refresh` | Bearer | — | `200` — new token | 403, 404 |
| `POST` | `/forgot-password` | Public | `email` | `200` — message | 400 |
| `POST` | `/reset-password` | Public | `token`, `password` | `200` — message | 400 |
| `POST` | `/logout` | Bearer | — | `200` — message | — |
| `POST` | `/verify-email` | Public | `token` | `200` — message | 400 |
| `POST` | `/send-verification` | Bearer | — | `200` — token | — |

### 5.2 Users (`/api/users`)

| Method | Path | Auth | Roles | Body/Query | Response |
|--------|------|------|-------|------------|----------|
| `GET` | `/` | Bearer | admin, task_assigner | `?role=` (admin only) | Array of users |
| `GET` | `/:id` | Bearer | admin | — | Single user |
| `PUT` | `/:id` | Bearer | admin | `name`, `email`, `role`, `is_active` | Message |
| `PUT` | `/:id/password` | Bearer | self, admin | `currentPassword`, `newPassword` | Message |
| `DELETE` | `/:id` | Bearer | admin | — | Message |

### 5.3 Equipment (`/api/equipment`)

| Method | Path | Auth | Roles | Body/Query | Response |
|--------|------|------|-------|------------|----------|
| `GET` | `/` | Bearer | All | `?status=`, `?search=`, `?assigned_to=`, `?page=`, `?limit=` | Paginated list |
| `POST` | `/` | Bearer | admin, task_assigner | `name`, `serial_no`, `description?`, `condition?` | `201` — Message + id |
| `PUT` | `/:id` | Bearer | admin, task_assigner | `name`, `description`, `serial_no`, `condition`, `status` | Message |
| `PUT` | `/:id/assign` | Bearer | admin, task_assigner | `assigned_to`, `expected_return_date?` | Message |
| `PUT` | `/:id/return` | Bearer | admin, task_assigner | — | Message |
| `GET` | `/:id/history` | Bearer | All | — | History array |
| `DELETE` | `/:id` | Bearer | admin | — | Soft-delete to `retired` |
| `GET` | `/:id/maintenance` | Bearer | All | — | Maintenance records |
| `POST` | `/:id/maintenance` | Bearer | admin, task_assigner | `description`, `cost?`, `performed_by?`, `date?` | `201` — Message + id |

### 5.4 Tasks (`/api/tasks`)

| Method | Path | Auth | Roles | Body/Query | Response |
|--------|------|------|-------|------------|----------|
| `GET` | `/` | Bearer | All | `?status=`, `?page=`, `?limit=` | Paginated list (role-filtered) |
| `POST` | `/` | Bearer | admin, task_assigner | `title`, `assigned_to`, `description?`, `priority?`, `due_date?`, `start_date?` | `201` — Message + id |
| `PUT` | `/:id` | Bearer | admin, task_assigner | `title`, `description`, `priority`, `due_date`, `start_date`, `assigned_to` | Message |
| `PUT` | `/:id/status` | Bearer | All | `status` (pending/in_progress/completed) | Message |
| `DELETE` | `/:id` | Bearer | admin, task_assigner | — | Message |
| `GET` | `/:id/comments` | Bearer | All | `?page=`, `?limit=` | Paginated comments |
| `POST` | `/:id/comments` | Bearer | All | `content` | `201` — Message + id |
| `GET` | `/:id/activity` | Bearer | All | `?page=`, `?limit=` | Paginated activities |
| `GET` | `/:id/assignees` | Bearer | All | — | Assignee list |
| `POST` | `/:id/assignees` | Bearer | admin, task_assigner | `user_id` | `201` — Message |
| `DELETE` | `/:id/assignees/:userId` | Bearer | admin, task_assigner | — | Message |

### 5.5 Dashboard (`/api/dashboard`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/stats` | Bearer | Returns role-specific counts (users, equipment, tasks, etc.) |

### 5.6 Attachments (`/api/attachments`)

| Method | Path | Auth | Roles | Body/Query | Response |
|--------|------|------|-------|------------|----------|
| `POST` | `/presign` | Bearer | All | `file_name`, `file_type`, `context_type`, `context_id` | `upload_url`, `attachment_id` |
| `POST` | `/:id/confirm` | Bearer | All | — | Confirm upload complete |
| `GET` | `/` | Bearer | All | `?context_type=`, `?context_id=` | Attachment list |
| `DELETE` | `/:id` | Bearer | admin, task_assigner | — | Message |

### 5.7 Notifications (`/api/notifications`)

| Method | Path | Auth | Body/Query | Response |
|--------|------|------|------------|----------|
| `POST` | `/register-device` | Bearer | `device_token`, `platform` | Message |
| `GET` | `/` | Bearer | `?page=`, `?limit=` | Paginated + `unread_count` |
| `PUT` | `/:id/read` | Bearer | — | Mark one read |
| `PUT` | `/read-all` | Bearer | — | Mark all read |

---

## 6. Role-Based Access Control (RBAC)

### 6.1 Permission Matrix

| Capability | Admin | Task Assigner | Worker |
|------------|-------|---------------|--------|
| **Manage Users** (CRUD) | ✅ Full | ❌ | ❌ |
| **List Users** | ✅ All | ✅ Workers only | ❌ |
| **Create Equipment** | ✅ | ✅ | ❌ |
| **Edit Equipment** | ✅ | ✅ | ❌ |
| **Assign Equipment** | ✅ | ✅ | ❌ |
| **Return Equipment** | ✅ | ✅ | ❌ |
| **Delete (Retire) Equipment** | ✅ | ❌ | ❌ |
| **View Equipment** | ✅ All | ✅ All | ✅ All |
| **Equipment Maintenance** | ✅ Create/View | ✅ Create/View | ❌ Create, ✅ View |
| **Create Tasks** | ✅ | ✅ | ❌ |
| **Edit Tasks** | ✅ | ✅ | ❌ |
| **Delete Tasks** | ✅ All | ✅ Own only | ❌ |
| **Update Task Status** | ✅ Any task | ✅ Any task | ✅ Own tasks only |
| **View Tasks** | ✅ All | ✅ Own created | ✅ Own assigned |
| **Add Comments** | ✅ | ✅ | ✅ |
| **Upload Attachments** | ✅ | ✅ | ✅ |
| **Notifications** | ✅ | ✅ | ✅ |
| **Dashboard** | ✅ Full stats | ✅ Scoped stats | ✅ Personal stats |

### 6.2 Authorization Rules Summary

| Rule | Enforced At |
|------|-------------|
| Public registration always creates `worker` role (admin/assigner only set via seed or admin panel) | Server (`auth.js`) |
| Admin can access ALL endpoints | Middleware + route checks |
| Task assigner can create/edit/assign/return equipment | `authorize('admin', 'task_assigner')` |
| Only admin can delete (retire) equipment | `authorize('admin')` |
| Task assigner can only delete tasks they created | Route-level ownership check |
| Workers see only their own assigned tasks | Route-level filter on `assigned_to` |
| Workers can only update status on their own tasks | Route-level ownership check |
| Workers cannot revert a task to `pending` | Route-level check |
| Completed tasks cannot be edited | Route-level check |
| Password change requires current password (except for admin) | Route-level check |

---

## 7. User Flows by Role

### 7.1 Admin Flow

```
Login (admin@test.com / password123)
  │
  ├── Dashboard (AdminDashboard)
  │     ├── Total Users / Equipment / Tasks counts
  │     ├── Quick links to Users / Equipment / Tasks
  │     └── Pull-to-refresh
  │
  ├── Users Screen (admin only)
  │     ├── List all users with search
  │     ├── Add new user (any role)
  │     ├── Edit user (name, email, role, active status)
  │     ├── Change user password (no current password needed)
  │     └── Delete user
  │
  ├── Equipment Screen
  │     ├── List all equipment with search (name, serial)
  │     ├── Filter by status (available/assigned/under_maintenance/retired)
  │     ├── Add new equipment (name + serial required)
  │     ├── Edit equipment details
  │     ├── Assign to a worker (shows workers list)
  │     ├── Return equipment from worker
  │     ├── Create maintenance record (sets status → under_maintenance)
  │     └── Delete (soft-delete → retired)
  │
  ├── Tasks Screen
  │     ├── List ALL tasks (across all assigners/workers)
  │     ├── Search and filter by status
  │     ├── Create task (assign to any worker)
  │     ├── Set priority (low/medium/high/urgent)
  │     ├── Set due date / start date
  │     ├── Edit task (unless completed)
  │     ├── Update task status (pending → in_progress → completed)
  │     ├── Add comments to any task
  │     ├── Add/remove multi-assignees
  │     ├── View activity feed
  │     └── Delete any task
  │
  └── Profile Screen
        ├── View/edit profile details
        ├── Change password
        ├── Toggle dark/light theme
        └── Logout
```

### 7.2 Task Assigner Flow

```
Login (assigner@test.com / password123)
  │
  ├── Dashboard (AssignerDashboard)
  │     ├── Total equipment / My created tasks counts
  │     └── Quick links to Equipment / Tasks
  │
  ├── Equipment Screen
  │     ├── List all equipment with search
  │     ├── Add new equipment
  │     ├── Edit equipment details
  │     ├── Assign to a worker
  │     ├── Return equipment
  │     ├── Create maintenance record
  │     └── Cannot delete (retire) equipment
  │
  ├── Tasks Screen
  │     ├── List ONLY tasks I created
  │     ├── Create task (assign to any worker)
  │     ├── Edit my tasks (unless completed)
  │     ├── Update status on any task I can see
  │     ├── Delete ONLY my own tasks
  │     ├── Add comments
  │     └── Manage multi-assignees
  │
  └── Profile Screen
        └── Same as admin (minus user management)
```

### 7.3 Worker Flow

```
Login (alice@test.com / password123)
  │
  ├── Dashboard (WorkerDashboard)
  │     ├── My assigned equipment count
  │     ├── My tasks breakdown (pending / in_progress / completed)
  │     └── Quick links to Equipment / Tasks
  │
  ├── Equipment Screen
  │     ├── List all equipment (read-only view)
  │     ├── Search and filter
  │     ├── See which equipment is assigned to me
  │     └── Cannot add/edit/assign/return/delete
  │
  ├── Tasks Screen
  │     ├── List ONLY tasks assigned to me
  │     ├── View priority, due date, overdue status
  │     ├── Start task (pending → in_progress)
  │     ├── Complete task (in_progress → completed)
  │     ├── Cannot revert to pending
  │     ├── Cannot edit task details
  │     ├── Cannot delete tasks
  │     └── Add comments to my tasks
  │
  └── Profile Screen
        └── Same as other roles
```

### 7.4 Cross-Cutting Flows

#### Task Lifecycle
```
[Pending] ──(Start)──→ [In Progress] ──(Complete)──→ [Completed]
    ↑                                                        │
    └────── (Cannot revert for worker) ──────────────────────┘
    └────── (Admin/Assigner can set any status) ─────────────┘
```

#### Equipment Lifecycle
```
[Available] ──(Assign)──→ [Assigned] ──(Return)──→ [Available]
     │                                                    │
     └──(Maintenance)──→ [Under Maintenance] ─────────────┘
     
                            [Any Status] ──(Delete/Retire)──→ [Retired]
                                   (admin only, soft-delete)
```

#### Notification Triggers
```
Task Created        → Notification to assigned worker (task_assigned)
Task Completed      → Notification to task creator (task_completed)
Equipment Assigned  → Notification to worker (equipment_assigned)
Comment Added       → Notification to the other party (comment_added)
```

---

## 8. Frontend Screens & Navigation

### 8.1 Navigation Structure

```
NavigationContainer
  │
  ├── [Authenticated]
  │     ├── Dashboard (role-based routing)
  │     │     ├── AdminDashboard (if role=admin)
  │     │     ├── AssignerDashboard (if role=task_assigner)
  │     │     └── WorkerDashboard (if role=worker)
  │     ├── Profile
  │     ├── Users (admin only)
  │     ├── Equipment (all roles)
  │     └── Tasks (all roles)
  │
  └── [Unauthenticated]
        ├── Login
        └── Register
```

### 8.2 Screen Details

| Screen | Roles | Description |
|--------|-------|-------------|
| **LoginScreen** | Public | Email/password form, validation, error display, link to Register |
| **RegisterScreen** | Public | Name/email/password/role form, auto-login on success |
| **AdminDashboard** | Admin | Stats cards (users/equipment/tasks), quick-nav cards, pull-to-refresh, Lottie animations |
| **AssignerDashboard** | Assigner | Scoped stats (equipment count, my tasks), quick-nav cards |
| **WorkerDashboard** | Worker | Personal stats (my equipment, my tasks breakdown), quick-nav cards |
| **ProfileScreen** | All | Edit name/email, change password, theme toggle, logout |
| **UsersScreen** | Admin only | User list with search, add/edit/delete users, modals, password change |
| **EquipmentScreen** | All | Equipment list with search, conditional CRUD based on role, assign/return/maintenance modals |
| **TasksScreen** | All | Task list with status badges, priority badges, overdue indicators, role-conditional actions, comments, multi-assignee support |

### 8.3 UI/UX Features

- **Dark/Light theme** via React Context (`ThemeContext`)
- **Lottie animations** for empty states and success overlays
- **Ionicons** throughout for visual cues
- **Pull-to-refresh** on all list screens
- **Search bars** on Equipment, Tasks, and Users screens
- **Status badges** with color coding (green=available/completed, yellow/warning=pending, blue=in_progress)
- **Priority badges** with color coding (red=high/urgent, yellow=medium, gray=low)
- **Splash/animated overlay** during app load
- Toast-style success animations

---

## 9. Feature Inventory

### 9.1 Core Features (P0)

| # | Feature | Status | Notes |
|---|---------|--------|-------|
| 1 | **User Registration & Login** | ✅ | JWT-based, bcrypt password hashing |
| 2 | **Three Role System** | ✅ | Admin / Task Assigner / Worker |
| 3 | **Equipment CRUD** | ✅ | Create, read, update, soft-delete |
| 4 | **Equipment Assign/Return** | ✅ | With history audit trail |
| 5 | **Task CRUD** | ✅ | With status workflow |
| 6 | **Task Assignment** | ✅ | To worker users |
| 7 | **Task Status Workflow** | ✅ | pending → in_progress → completed |
| 8 | **Role-Based Access Control** | ✅ | On both API and UI |
| 9 | **Dashboard (Role-Scoped)** | ✅ | Stats per role |

### 9.2 Advanced Features (P0)

| # | Feature | Status | Notes |
|---|---------|--------|-------|
| 10 | **Task Due Dates & Priority** | ✅ | 4 priority levels, `is_overdue` virtual |
| 11 | **File Attachments** | ✅ | Presign/confirm pattern, context-bound |
| 12 | **Task Comments & Activity Feed** | ✅ | Per-task comments + auto-logged activity |
| 13 | **Notifications** | ✅ | 9 notification types, auto-triggered |
| 14 | **Auth Hardening** | ✅ | Logout, email verification flow, forgot/reset password, refresh tokens |
| 15 | **Race Condition Protection** | ✅ | Concurrent assign/status-update safe |

### 9.3 Extended Features (P1)

| # | Feature | Status | Notes |
|---|---------|--------|-------|
| 16 | **Equipment Condition Tracking** | ✅ | good/fair/damaged |
| 17 | **Equipment Maintenance Records** | ✅ | With cost tracking, auto status change |
| 18 | **Multi-Assignee Tasks** | ✅ | Join table with unique constraint |
| 19 | **Equipment History Audit** | ✅ | Every assign/return logged |
| 20 | **Soft-Delete (Retire Equipment)** | ✅ | Status → retired, data preserved |
| 21 | **Paginated APIs** | ✅ | All list endpoints support page/limit |

### 9.4 Infrastructure & Quality

| # | Feature | Status | Notes |
|---|---------|--------|-------|
| 22 | **Unit Tests (102)** | ✅ | 7 test suites, Jest |
| 23 | **E2E Tests (91)** | ✅ | Comprehensive, covers all endpoints + race conditions |
| 24 | **Rate Limiting** | ✅ | Configurable global + auth-specific limits |
| 25 | **Helmet Security Headers** | ✅ | HTTP headers hardening |
| 26 | **CORS Configuration** | ✅ | Configurable via env |
| 27 | **Compression (gzip)** | ✅ | Express compression middleware |
| 28 | **MongoDB Transactions** | ✅ | For equipment assign/return atomicity |
| 29 | **Seed Script** | ✅ | 4 users, 5 equipment, 5 tasks |
| 30 | **JWT Token Management** | ✅ | 7d expiry, refresh, auto-clear on 401 |
| 31 | **Dark/Light Theme** | ✅ | React Context-based theme switching |
| 32 | **Pull-to-Refresh** | ✅ | All list screens |

---

## 10. Security Implementation

| Measure | Implementation |
|---------|---------------|
| **Password Hashing** | bcryptjs, 10 salt rounds |
| **JWT Authentication** | Bearer token in Authorization header |
| **Token Expiry** | 7 days (configurable via JWT_EXPIRES_IN) |
| **Rate Limiting** | Global: 1000 req/15min, Auth: 20 req/15min (both env-configurable) |
| **HTTP Headers** | Helmet middleware (X-Frame-Options, X-XSS-Protection, etc.) |
| **CORS** | Configurable origin via CORS_ORIGIN env var |
| **Body Size Limit** | 5MB max JSON payload |
| **Compression** | gzip via compression middleware |
| **Input Validation** | Server-side field validation on all endpoints |
| **Email Validation** | Regex validation on registration |
| **Role Enforcement** | Server-side authorize middleware + route-level checks |
| **Ownership Checks** | Task assigner can only delete own tasks; worker only updates own tasks |
| **No Public Admin Registration** | Public registration always forces worker role |
| **Password Change** | Current password required (except admin) |
| **Deactivated Accounts** | Login blocked with 403 |
| **Auto-Logout on 401** | Frontend clears token when API returns 401 |
| **Race Condition Safety** | Atomic findOneAndUpdate with status filter + MongoDB transactions |

---

## 11. Testing Coverage

### 11.1 Unit & Integration Tests (Jest)

| Suite | Tests | Type | Description |
|-------|-------|------|-------------|
| `auth.test.js` | 14 | Unit (mocked) | Registration, login, refresh, forgot/reset password |
| `users.test.js` | 8 | Unit (mocked) | User listing, update, delete, password change |
| `equipment.test.js` | 13 | Unit (mocked) | Equipment CRUD, assign, return, maintenance |
| `tasks.test.js` | 12 | Unit (mocked) | Task CRUD, status workflow, comments, assignees |
| `dashboard.test.js` | 4 | Unit (mocked) | Stats for all 3 roles |
| `middleware.test.js` | 6 | Unit (direct) | Auth middleware: token validation, role authorization |
| `integration.test.js` | 45 | Integration (real MongoDB) | Full end-to-end flows with real database |
| **Total** | **102** | — | — |

### 11.2 E2E Tests (HTTP-level)

| Section | Tests | Description |
|---------|-------|-------------|
| Auth | 16 | Register, login, refresh, logout, forgot/reset password, verify email |
| Users | 9 | List, filter, update, password change, delete |
| Equipment | 18 | CRUD, assign/return, maintenance, soft-delete, history |
| Tasks | 20 | CRUD, status workflow, comments, activity, assignees, ownership |
| Race Conditions | 3 | Concurrent equipment assign, task status update, task completion |
| Attachments | 4 | Presign, confirm, list, validation |
| Notifications | 4 | Device registration, list, read, read-all |
| Dashboard | 3 | Stats for all 3 roles |
| Edge Cases | 7 | Long names, unicode, expired token, no auth, 404, health check |
| **Total** | **91** | — |

### 11.3 CI/Quality

- All 193 tests pass with 100% pass rate
- Race condition tests verify concurrency safety (1-of-5 succeed pattern)
- Edge case tests cover unicode, long strings, special regex, expired tokens

---

## 12. Environment & Configuration

### 12.1 Backend Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `5000` | Server port |
| `MONGO_URI` | `mongodb://localhost:27017/lab_management` | MongoDB connection string |
| `JWT_SECRET` | (must be set) | Secret for JWT signing |
| `JWT_EXPIRES_IN` | `7d` | Token validity period |
| `NODE_ENV` | `development` | Environment mode |
| `CORS_ORIGIN` | `*` | Allowed CORS origins (comma-separated) |
| `RATE_LIMIT_MAX` | `1000` | Global rate limit (requests per 15min) |
| `AUTH_RATE_LIMIT_MAX` | `20` | Auth rate limit (requests per 15min) |

### 12.2 Frontend Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `EXPO_PUBLIC_API_URL` | `http://10.0.2.2:5000/api` | Backend API URL (Android emulator default; change for iOS/physical device) |

---

## 13. Seed Data

Running `node seed.js` populates the database with:

### Users (4)

| Email | Password | Role |
|-------|----------|------|
| `admin@test.com` | `password123` | admin |
| `assigner@test.com` | `password123` | task_assigner |
| `alice@test.com` | `password123` | worker |
| `bob@test.com` | `password123` | worker |

### Equipment (5)

| Name | Serial | Initial Status |
|------|--------|----------------|
| Microscope X200 | MIC-2024-001 | Assigned to Alice |
| Centrifuge C500 | CEN-2024-002 | Available |
| Spectrophotometer | SPE-2024-003 | Available |
| PCR Thermocycler | PCR-2024-004 | Available |
| Analytical Balance | BAL-2024-005 | Available |

### Tasks (5)

| Title | Assigned To | Status | Priority |
|-------|-------------|--------|----------|
| Calibrate Microscope | Alice | Pending | High |
| Clean Centrifuge | Bob | Pending | Medium |
| Order Reagents | Alice | Pending | Low |
| Update Inventory | Bob | Completed | Medium |
| Review Safety Protocols | Alice | In Progress | High |

---

## 14. Future Enhancements

### Suggested Next Features

| # | Feature | Priority | Notes |
|---|---------|----------|-------|
| 1 | **Push Notifications** | High | Device token registration endpoint ready; needs push service integration (FCM/APNs) |
| 2 | **Real Equipment Image Upload** | High | Presign endpoint ready; needs cloud storage (S3/Cloudinary) integration |
| 3 | **QR/Barcode Scanning** | Medium | Scan equipment serial numbers for quick lookup |
| 4 | **Task Recurrence** | Medium | Recurring tasks (daily/weekly/monthly calibrations) |
| 5 | **Email Notifications** | Low | Transactional emails for task assignments, due dates |
| 6 | **Advanced Reports** | Low | Export equipment usage reports, maintenance cost analysis |
| 7 | **Offline Mode** | Low | Cache last-loaded data for offline viewing |
| 8 | **Multi-Lab / Organization** | Low | Tenant isolation for multi-lab deployments |

---

*Document generated from codebase analysis. All endpoints, models, and behaviors reflect the current implementation.*
