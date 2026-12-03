# CNU Free Backend

Node.js + TypeScript + Express + Supabase API workspace for the CNU Free Vacant Schedule Tracker.

## Implemented Tickets

- `[BE-01]` Backend Foundation (Express, Error handling, Health check, TypeScript)
- `[BE-02]` Core PostgreSQL Relational Schema & Types
- `[BE-03]` Supabase Auth JWT Verification Middleware (`requireAuth`, `optionalAuth`)
- `[BE-04]` User Profile & Settings APIs (`/api/profile`)
- `[BE-05]` Personal Schedule CRUD APIs (`/api/schedules`)
- `[BE-06]` Friend Discovery & Connection APIs (`/api/friends`)
- `[BE-07]` Friend Group Management APIs (`/api/groups`)
- `[BE-08]` Availability & Overlap Engine (`/api/availability`)
- `[BE-09]` Row-Level Security (RLS) & Permission Enforcement
- `[BE-10]` **OCR Schedule Import API** (`/api/ocr/import`)
- `[BE-11]` **Notifications Service** (`/api/notifications`)
- `[BE-12]` **Shareable Link APIs** (`/api/share-links`, `/api/shared/:token`)

---

## Setup & Running

1. **Install dependencies**:
   ```bash
   cd backend
   npm install
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Provide your Supabase and Gemini credentials in `backend/.env`:
   - `PORT`: API server port (default: 4000)
   - `NODE_ENV`: `development` | `test` | `production`
   - `CORS_ORIGINS`: Comma-separated list of allowed origins (e.g., `http://localhost:8081`)
   - `SUPABASE_PROJECT_ID`: Supabase project reference
   - `SUPABASE_URL`: `https://<project-ref>.supabase.co`
   - `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`): Supabase anon/publishable API key
   - `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`): Supabase service role/secret key (server-side only)
   - `SUPABASE_STORAGE_BUCKET_TIMETABLES`: Private storage bucket name (default: `timetables`)
   - `GEMINI_API_KEY`: Google AI Studio Gemini API key for timetable OCR
   - `GEMINI_MODEL`: Gemini multimodal model ID (default: `gemini-3.5-flash-lite`)
   - `GEMINI_TIMEOUT_MS`: OCR API timeout in milliseconds (default: `45000`)
   - `CLIENT_BASE_URL`: Frontend client URL for shareable links (default: `http://localhost:8081`)

3. **Database migrations**:
   Migrations are located under `backend/supabase/migrations/`:
   - `20261123000100_init_core_schema.sql` (Core tables including `notifications` and `shared_links`)
   - `20261123000200_auth_profile_trigger.sql` (Auth triggers for profiles)
   - `20261128000300_be09_rls_policies.sql` (Row-Level Security policies for all tables)
   - `20261128000400_be08_availability_rpc.sql` (PostgreSQL RPC overlap functions)
   - `20261203000500_unique_ci_username_email.sql` (Case-insensitive unique indexes on username and email)
   - `20261203000600_be10_be11_storage_and_realtime.sql` (Private `timetables` Storage bucket + RLS policies, and `supabase_realtime` publication for `public.notifications`)

4. **Run TypeScript check and test suites**:
   ```bash
   npm run typecheck
   npm test
   ```

5. **Start development server**:
   ```bash
   npm run dev
   ```

---

## API Reference: BE-10 to BE-12

### BE-10: OCR Schedule Import API

Extracts course schedules from timetable images using the Google GenAI SDK (Gemini 2.5 Flash / 1.5 Flash).

#### `POST /api/ocr/import`
- **Authentication**: Required (`Authorization: Bearer <jwt>`)
- **Content-Type**: `multipart/form-data`
- **Body Fields**:
  - `image`: Supported image file (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`), max 10 MB.
- **Workflow & Persistence Guarantee**:
  - Uploads the timetable image to a private, user-scoped Supabase Storage path (`timetables/${userId}/${timestamp}-${uuid}.${ext}`).
  - Calls Gemini API with structured JSON output and schema validation.
  - Normalizes Philippine university day conventions (`M Th`, `T F`, `M W F`, `Sat`, etc.) and time intervals.
  - **Does NOT save extracted classes to the database.** Returns data for review and user editing. The user confirms entries via `POST /api/schedules` (`[BE-05]`).
- **Response Format (200 OK)**:
  ```json
  {
    "success": true,
    "message": "Timetable image processed successfully. Please review extracted entries before confirming.",
    "data": {
      "isSchedule": true,
      "confidence": 0.98,
      "semester": "1st Semester 2026-2027",
      "detectedFeatures": ["Course Code", "Days", "Time", "Room"],
      "rejectionReason": null,
      "entries": [
        {
          "id": "ocr-1732958000000-1",
          "activityName": "CMSC 142",
          "courseCode": "CMSC 142",
          "date": "M Th",
          "time": "8:00 AM - 9:30 AM",
          "room": "AL211A",
          "isBusy": true,
          "dayOfWeek": 1,
          "dayKey": "mon",
          "dayName": "Monday",
          "daysOfWeek": [1, 4],
          "startTime": "8:00 AM",
          "endTime": "9:30 AM",
          "startTime24": "08:00:00",
          "endTime24": "09:30:00",
          "confidence": 0.98,
          "isAmbiguous": false,
          "validationErrors": []
        }
      ],
      "summary": {
        "totalDetected": 1,
        "validCount": 1,
        "ambiguousCount": 0,
        "hasErrors": false
      }
    }
  }
  ```

---

### BE-11: Notifications Service

Manages user notifications for incoming friend requests, accepted friend requests, and friend schedule changes.

#### `GET /api/notifications`
- **Authentication**: Required (`Authorization: Bearer <jwt>`)
- **Query Parameters**:
  - `page`: Page number (integer >= 1, default `1`)
  - `limit`: Items per page (integer 1-100, default `20`)
  - `filter`: `'all'` | `'unread'` (default `'all'`)
  - `category`: Optional filter (`'friend_request_received'` | `'friend_request_accepted'` | `'friend_schedule_updated'`)
- **Response Format (200 OK)**:
  ```json
  {
    "success": true,
    "data": {
      "notifications": [
        {
          "id": "d04e1c25-f86a-4952-b88d-4f0f04c6cb77",
          "userId": "uuid",
          "category": "friend_request_received",
          "title": "New Friend Request",
          "detailText": "Jane Doe sent you a friend request.",
          "isRead": false,
          "createdAt": "2026-11-30T09:00:00.000Z",
          "timeGroup": "TODAY",
          "timestampLabel": "5m ago",
          "actionText": "sent you a friend request",
          "badgeLabel": "Friend request",
          "targetScreen": "friend_requests",
          "actor": {
            "id": "actor-uuid",
            "fullName": "Jane Doe",
            "username": "janedoe",
            "avatarUrl": null,
            "initials": "JD"
          },
          "metadata": { "requestId": "req-uuid" }
        }
      ],
      "total": 1,
      "unreadCount": 1,
      "page": 1,
      "limit": 20,
      "totalPages": 1
    }
  }
  ```

#### `GET /api/notifications/unread-count`
- **Authentication**: Required
- **Response**: `{ "success": true, "data": { "unreadCount": 1 } }`

#### `PATCH /api/notifications/:id/read`
- **Authentication**: Required
- **Path Parameter**: `:id` (UUID)
- **Description**: Marks notification as read. Verifies recipient ownership (`user_id = auth.uid()`). Returns 404 if not found or unauthorized.

#### `PATCH /api/notifications/read-all`
- **Authentication**: Required
- **Description**: Marks all unread notifications belonging to the caller as read.
- **Response**: `{ "success": true, "message": "Successfully marked 3 notifications as read.", "data": { "updatedCount": 3 } }`

#### Event & Realtime Subscriptions
- **Automatic Event Integration**: Connected with `[BE-05]` (schedule updates notify friends who have `notify_schedule_updates = true`) and `[BE-06]` (friend requests and acceptances).
- **Supabase Realtime Client Subscription**:
  Frontend clients subscribe to the `notifications` table for live updates:
  ```typescript
  const subscription = supabase
    .channel('user-notifications')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${currentUser.id}`,
      },
      (payload) => {
        // Handle incoming live notification
      }
    )
    .subscribe();
  ```

---

### BE-12: Shareable Link APIs

Allows users to generate, configure, and manage shareable schedule links with server-enforced expiration and permission masking.

#### Management Endpoints (Owner Scoped)

- `POST /api/share-links`
  - **Authentication**: Required
  - **Body Format**:
    ```json
    {
      "permission": "free_busy_only",
      "expiration": "7_days",
      "specificHours": {
        "startHour": "08:00 AM",
        "endHour": "05:00 PM",
        "days": ["M", "T", "W", "Th", "F"]
      }
    }
    ```
  - **Token Security**: Generates 256 bits of cryptographic entropy (`cnu_<random32bytes>`). Hashes with SHA-256 for storage in `shared_links.token`. Returns raw token and URL once at creation time.
  - **Response (201 Created)**:
    ```json
    {
      "success": true,
      "message": "Shareable schedule link created successfully.",
      "data": {
        "link": {
          "id": "uuid",
          "userId": "uuid",
          "permission": "free_busy_only",
          "specificHours": null,
          "expiresAt": "2026-12-07T09:00:00.000Z",
          "isEnabled": true,
          "status": "active",
          "createdAt": "2026-11-30T09:00:00.000Z",
          "updatedAt": "2026-11-30T09:00:00.000Z"
        },
        "token": "cnu_xxxxxxxxxxxxxxxxxxxxxxxxxxxx",
        "shareUrl": "http://localhost:8081/shared/cnu_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
      }
    }
    ```

- `GET /api/share-links`
  - **Authentication**: Required
  - **Description**: Returns all share links created by the user, classified with status (`active`, `expired`, or `revoked`).

- `GET /api/share-links/:id`
  - **Authentication**: Required
  - **Description**: Retrieves single share link details.

- `PATCH /api/share-links/:id/revoke`
  - **Authentication**: Required
  - **Description**: Disables link (`is_enabled: false`). Immediate access termination.

- `DELETE /api/share-links/:id`
  - **Authentication**: Required
  - **Description**: Permanently removes share link.

#### Public / Token Schedule Access

- `GET /api/shared/:token`
  - **Authentication**: Public / Optional (`optionalAuth` checks viewer for BE-09 block list)
  - **Server-Side Enforcement**:
    - Validates token against SHA-256 hash in `shared_links`.
    - Checks `is_enabled == true` (returns 404 `LINK_REVOKED` if disabled).
    - Checks `expires_at > now()` (returns 410 `LINK_EXPIRED` if past deadline).
    - Checks BE-09 block-list (`blocked_users`): denied (403 `ACCESS_DENIED`) if blocked.
    - Checks owner visibility: if owner set visibility to `only_me`, returns 403 `VISIBILITY_RESTRICTED`.
  - **Permission Masking**:
    - `free_busy_only`: Masks titles to `"Busy"`, strips room and notes.
    - `specific_hours`: Filters classes to only the configured days and time range.
    - `full_schedule`: Returns complete schedule items.
  - **Response (200 OK)**:
    ```json
    {
      "success": true,
      "data": {
        "owner": {
          "id": "owner-uuid",
          "fullName": "Jane Doe",
          "username": "janedoe",
          "avatarUrl": null,
          "initials": "JD"
        },
        "linkInfo": {
          "permission": "free_busy_only",
          "expiresAt": "2026-12-07T09:00:00.000Z"
        },
        "schedules": [
          {
            "id": "sched-uuid",
            "userId": "owner-uuid",
            "title": "Busy",
            "isBusy": true,
            "dayOfWeek": 1,
            "dayKey": "mon",
            "dayName": "Monday",
            "startTime": "08:00:00",
            "endTime": "09:30:00",
            "startTime12h": "8:00 AM",
            "endTime12h": "9:30 AM",
            "timeRange": "8:00 AM - 9:30 AM",
            "room": null,
            "notes": null,
            "isRecurring": true
          }
        ]
      }
    }
    ```
