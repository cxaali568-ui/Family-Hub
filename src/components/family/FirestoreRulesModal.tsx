import React, { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Copy, Check, ShieldAlert, ExternalLink } from 'lucide-react';

interface FirestoreRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FIRESTORE_RULES_TEXT = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function isAuthenticated() {
      return request.auth != null;
    }

    function isOwner(userId) {
      return isAuthenticated() && request.auth.uid == userId;
    }

    function isFamilyMember(familyId) {
      return isAuthenticated() && (
        (exists(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)) &&
         (!('status' in get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data) ||
          get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data.status in ['active', 'approved'])) ||
        (exists(/databases/$(database)/documents/families/$(familyId)) &&
         get(/databases/$(database)/documents/families/$(familyId)).data.createdBy == request.auth.uid)
      );
    }

    function isFamilyAdminOrOwner(familyId) {
      return isAuthenticated() && (
        (exists(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)) &&
         get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data.role in ['owner', 'admin'] &&
         (!('status' in get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data) ||
          get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data.status in ['active', 'approved'])) ||
        (exists(/databases/$(database)/documents/families/$(familyId)) &&
         get(/databases/$(database)/documents/families/$(familyId)).data.createdBy == request.auth.uid)
      );
    }

    function isFamilyOwner(familyId) {
      return isAuthenticated() && (
        (exists(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)) &&
         get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data.role == 'owner' &&
         (!('status' in get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data) ||
          get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + request.auth.uid)).data.status in ['active', 'approved'])) ||
        (exists(/databases/$(database)/documents/families/$(familyId)) &&
         get(/databases/$(database)/documents/families/$(familyId)).data.createdBy == request.auth.uid)
      );
    }

    function isTargetFamilyMember(familyId, targetUid) {
      return (exists(/databases/$(database)/documents/familyMembers/$(familyId + '_' + targetUid)) &&
         (!('status' in get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + targetUid)).data) ||
          get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + targetUid)).data.status in ['active', 'approved'])) ||
        (exists(/databases/$(database)/documents/families/$(familyId)) &&
         get(/databases/$(database)/documents/families/$(familyId)).data.createdBy == targetUid);
    }

    function isTargetFamilyAdminOrOwner(familyId, targetUid) {
      return (exists(/databases/$(database)/documents/familyMembers/$(familyId + '_' + targetUid)) &&
         get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + targetUid)).data.role in ['owner', 'admin'] &&
         (!('status' in get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + targetUid)).data) ||
          get(/databases/$(database)/documents/familyMembers/$(familyId + '_' + targetUid)).data.status in ['active', 'approved'])) ||
        (exists(/databases/$(database)/documents/families/$(familyId)) &&
         get(/databases/$(database)/documents/families/$(familyId)).data.createdBy == targetUid);
    }

    // --- Users Collection (Strictly Owner-Only Private Profile + /private Subcollection) ---
    match /users/{userId} {
      allow get: if isOwner(userId);
      allow list: if false;
      allow create, update: if isOwner(userId) &&
        (!('id' in request.resource.data) || request.resource.data.id == userId);
      allow delete: if false;

      match /private/{docId} {
        allow read, write: if isOwner(userId);
      }
    }

    // --- Minimal Public Name Directory (Zero PII: no email, phone, aliases, status, or lastLoginAt) ---
    match /userDirectory/{userId} {
      allow get: if isAuthenticated();
      allow list: if isAuthenticated() &&
        request.query.limit != null &&
        request.query.limit <= 30;
      allow create, update: if isOwner(userId) &&
        request.resource.data.id == userId &&
        request.resource.data.name is string &&
        request.resource.data.nameLower is string &&
        request.resource.data.keys().hasOnly(['id', 'name', 'nameLower', 'avatar', 'updatedAt']);
      allow delete: if isOwner(userId);
    }

    // --- Exact-Match Lookup Indexes (No list/enumeration allowed) ---
    match /userLookupByEmail/{emailKey} {
      allow get: if isAuthenticated();
      allow list: if false;
      allow create, update: if isAuthenticated() &&
        request.resource.data.uid == request.auth.uid &&
        request.auth.token.email != null &&
        emailKey == request.auth.token.email.lower() &&
        request.resource.data.keys().hasOnly(['uid', 'displayName', 'avatar', 'updatedAt']);
      allow delete: if isAuthenticated() && resource.data.uid == request.auth.uid;
    }

    match /userLookupByPhone/{phoneKey} {
      allow get: if isAuthenticated();
      allow list: if false;
      allow create, update: if isAuthenticated() &&
        request.resource.data.uid == request.auth.uid &&
        (resource == null || resource.data.uid == request.auth.uid) &&
        phoneKey.matches('^[0-9]{7,15}$') &&
        request.resource.data.keys().hasOnly(['uid', 'displayName', 'avatar', 'updatedAt']);
      allow delete: if isAuthenticated() && resource.data.uid == request.auth.uid;
    }

    // --- Families Collection ---
    match /families/{familyId} {
      allow get: if isAuthenticated() && (resource == null || isFamilyMember(familyId));
      allow list: if isAuthenticated() && (
        resource.data.createdBy == request.auth.uid ||
        isFamilyMember(resource.data.id)
      );
      allow create: if isAuthenticated() &&
        request.resource.data.id == familyId &&
        request.resource.data.createdBy == request.auth.uid;
      allow update: if isAuthenticated() && isFamilyAdminOrOwner(familyId) &&
        request.resource.data.createdBy == resource.data.createdBy &&
        request.resource.data.id == resource.data.id;
      allow delete: if isAuthenticated() && isFamilyOwner(familyId);

      // --- Member Profiles Subcollection ---
      match /memberProfiles/{memberId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          (
            isFamilyAdminOrOwner(familyId) ||
            request.resource.data.userId == request.auth.uid
          ) &&
          request.resource.data.familyId == familyId;
        allow update: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          (
            isFamilyAdminOrOwner(familyId) ||
            (
              resource.data.userId != null &&
              resource.data.userId == request.auth.uid &&
              request.resource.data.userId == resource.data.userId
            )
          ) &&
          request.resource.data.familyId == resource.data.familyId;
        allow delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
      }

      // --- Members Subcollection (alias for memberProfiles) ---
      match /members/{memberId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          (
            isFamilyAdminOrOwner(familyId) ||
            request.resource.data.userId == request.auth.uid
          ) &&
          request.resource.data.familyId == familyId;
        allow update: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          (
            isFamilyAdminOrOwner(familyId) ||
            (
              resource.data.userId != null &&
              resource.data.userId == request.auth.uid &&
              request.resource.data.userId == resource.data.userId
            )
          ) &&
          request.resource.data.familyId == resource.data.familyId;
        allow delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
      }

      // --- Children & School Subcollection ---
      match /children/{childId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyAdminOrOwner(familyId) && request.resource.data.familyId == familyId;
        allow update: if isAuthenticated() && isFamilyAdminOrOwner(familyId) && request.resource.data.familyId == resource.data.familyId;
        allow delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);

        match /guardians/{guardianId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
        }

        match /fees/{feeId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
          allow update, delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
        }

        match /documents/{docId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
          allow update, delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
        }
      }

      // --- Medical Profiles Subcollection ---
      match /medicalProfiles/{profileId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          (!('createdBy' in request.resource.data) || request.resource.data.createdBy == request.auth.uid);
        allow update: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          (!('createdBy' in resource.data) ? !('createdBy' in request.resource.data) : request.resource.data.createdBy == resource.data.createdBy);
        allow delete: if isAuthenticated() && (isFamilyAdminOrOwner(familyId) || resource.data.createdBy == request.auth.uid);

        match /allergies/{allergyId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
          allow update: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == resource.data.familyId;
          allow delete: if isAuthenticated() && isFamilyMember(familyId);
        }

        match /conditions/{conditionId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
          allow update: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == resource.data.familyId;
          allow delete: if isAuthenticated() && isFamilyMember(familyId);
        }

        match /medicines/{medicineId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
          allow update: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == resource.data.familyId;
          allow delete: if isAuthenticated() && isFamilyMember(familyId);
        }

        match /doctors/{doctorId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
          allow update: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == resource.data.familyId;
          allow delete: if isAuthenticated() && isFamilyMember(familyId);
        }

        match /documents/{docId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
          allow update: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == resource.data.familyId;
          allow delete: if isAuthenticated() && isFamilyMember(familyId);
        }
      }

      // --- Medical Appointments Subcollection ---
      match /medicalAppointments/{appointmentId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
        allow update: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == resource.data.familyId;
        allow delete: if isAuthenticated() && isFamilyMember(familyId);
      }

      // --- Special Care Profiles Subcollection ---
      match /specialCare/{careProfileId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyAdminOrOwner(familyId) && request.resource.data.familyId == familyId;
        allow update: if isAuthenticated() && isFamilyAdminOrOwner(familyId) && request.resource.data.familyId == resource.data.familyId;
        allow delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);

        match /needs/{needId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
        }

        match /routines/{routineId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
        }

        match /tasks/{taskId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyMember(familyId);
        }
      }

      // --- Family Expenses Subcollection ---
      match /expenses/{expenseId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          request.resource.data.createdBy == request.auth.uid;
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          request.resource.data.createdBy == resource.data.createdBy &&
          (
            isFamilyAdminOrOwner(familyId) ||
            resource.data.createdBy == request.auth.uid
          );
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );
      }

      // --- Expense Categories Subcollection ---
      match /expenseCategories/{categoryId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) && request.resource.data.familyId == familyId;
        allow update, delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
      }

      // --- Monthly Budgets Subcollection ---
      match /budgets/{budgetId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyAdminOrOwner(familyId) && request.resource.data.familyId == familyId;
        allow update: if isAuthenticated() && isFamilyAdminOrOwner(familyId) && request.resource.data.familyId == resource.data.familyId;
        allow delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
      }

      // --- Bills Management Subcollection ---
      match /bills/{billId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          (!('createdBy' in request.resource.data) || request.resource.data.createdBy == request.auth.uid);
        allow update: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          (!('createdBy' in resource.data) ? !('createdBy' in request.resource.data) : request.resource.data.createdBy == resource.data.createdBy);
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );

        match /payments/{paymentId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyMember(familyId);
        }

        match /documents/{docId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyMember(familyId);
        }
      }

      // --- Bill Templates Subcollection (Recurring) ---
      match /billTemplates/{templateId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow write: if isAuthenticated() && isFamilyMember(familyId);
      }

      // --- Bill Types Subcollection ---
      match /billTypes/{typeId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId);
        allow update, delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
      }

      // --- Family Notes & Urgent Needs Subcollection ---
      match /notes/{noteId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          request.resource.data.createdBy == request.auth.uid;
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          request.resource.data.createdBy == resource.data.createdBy;
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );

        match /attachments/{attachmentId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyMember(familyId);
        }
      }

      // --- Note Categories Subcollection ---
      match /noteCategories/{categoryId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId);
        allow update, delete: if isAuthenticated() && isFamilyAdminOrOwner(familyId);
      }

      // --- Family Information Center Subcollection ---
      match /information/{informationId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          request.resource.data.createdBy == request.auth.uid;
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          request.resource.data.createdBy == resource.data.createdBy;
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );

        match /attachments/{attachmentId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyMember(familyId);
        }
      }

      // --- Photo Albums & Photos Subcollections ---
      match /albums/{albumId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          request.resource.data.createdBy == request.auth.uid;
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          request.resource.data.createdBy == resource.data.createdBy;
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );

        match /photos/{photoId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow create: if isAuthenticated() && isFamilyMember(familyId) &&
            request.resource.data.familyId == familyId &&
            request.resource.data.uploadedBy == request.auth.uid;
          allow update: if isAuthenticated() && isFamilyMember(familyId) &&
            request.resource.data.familyId == resource.data.familyId &&
            request.resource.data.uploadedBy == resource.data.uploadedBy;
          allow delete: if isAuthenticated() && (
            isFamilyAdminOrOwner(familyId) ||
            resource.data.uploadedBy == request.auth.uid
          );
        }
      }

      // --- Personal Photo Favorites Subcollection ---
      match /photoFavorites/{favoriteId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          request.resource.data.userId == request.auth.uid &&
          request.resource.data.familyId == familyId;
        allow update, delete: if isAuthenticated() &&
          isFamilyMember(familyId) &&
          resource.data.userId == request.auth.uid;
      }

      // --- Family Events & Planner Subcollection ---
      match /events/{eventId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          request.resource.data.createdBy == request.auth.uid;
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          (
            isFamilyAdminOrOwner(familyId) ||
            resource.data.createdBy == request.auth.uid
          );
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );

        match /attachments/{attachmentId} {
          allow read: if isAuthenticated() && isFamilyMember(familyId);
          allow write: if isAuthenticated() && isFamilyMember(familyId);
        }
      }

      // --- Family Reminders Subcollection ---
      match /reminders/{reminderId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          request.resource.data.createdBy == request.auth.uid;
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          (!('createdBy' in resource.data) ? !('createdBy' in request.resource.data) : request.resource.data.createdBy == resource.data.createdBy);
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );
      }

      // --- Family AI Conversations Subcollection ---
      match /aiConversations/{conversationId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          request.resource.data.createdBy == request.auth.uid;
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          (!('createdBy' in resource.data) ? !('createdBy' in request.resource.data) : request.resource.data.createdBy == resource.data.createdBy);
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.createdBy == request.auth.uid
        );
      }

      // --- Family Documents Subcollection ---
      match /documents/{documentId} {
        allow read: if isAuthenticated() && isFamilyMember(familyId);
        allow create: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == familyId &&
          (!('uploadedById' in request.resource.data) || request.resource.data.uploadedById == request.auth.uid);
        allow update: if isAuthenticated() && isFamilyMember(familyId) &&
          request.resource.data.familyId == resource.data.familyId &&
          (!('uploadedById' in resource.data) ? !('uploadedById' in request.resource.data) : request.resource.data.uploadedById == resource.data.uploadedById);
        allow delete: if isAuthenticated() && (
          isFamilyAdminOrOwner(familyId) ||
          resource.data.uploadedById == request.auth.uid
        );
      }
    }

    // --- Family Memberships Collection ---
    match /familyMembers/{membershipId} {
      allow get: if isAuthenticated() && (
        resource == null ||
        resource.data.userId == request.auth.uid ||
        isFamilyMember(resource.data.familyId)
      );
      allow list: if isAuthenticated() && (
        resource.data.userId == request.auth.uid ||
        isFamilyMember(resource.data.familyId)
      );

      // Creation:
      // 1. Family creator initializing owner membership
      // 2. Family admin/owner adding a member (admins cannot assign 'owner')
      // 3. Invited user redeeming a valid pending familyInvites record
      allow create: if isAuthenticated() &&
        request.resource.data.familyId is string &&
        request.resource.data.familyId.size() > 0 &&
        request.resource.data.userId is string &&
        request.resource.data.userId.size() > 0 &&
        membershipId == request.resource.data.familyId + '_' + request.resource.data.userId &&
        request.resource.data.role in ['owner', 'admin', 'member'] &&
        (!('status' in request.resource.data) || request.resource.data.status in ['active', 'approved', 'pending']) &&
        (
          (
            request.resource.data.userId == request.auth.uid &&
            request.resource.data.role == 'owner' &&
            exists(/databases/$(database)/documents/families/$(request.resource.data.familyId)) &&
            get(/databases/$(database)/documents/families/$(request.resource.data.familyId)).data.createdBy == request.auth.uid
          ) ||
          (
            isFamilyAdminOrOwner(request.resource.data.familyId) &&
            (request.resource.data.role != 'owner' || isFamilyOwner(request.resource.data.familyId))
          ) ||
          (
            request.resource.data.userId == request.auth.uid &&
            'inviteId' in request.resource.data &&
            request.resource.data.inviteId is string &&
            request.resource.data.inviteId.size() > 0 &&
            exists(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)) &&
            get(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)).data.familyId == request.resource.data.familyId &&
            get(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)).data.status == 'pending' &&
            request.resource.data.role == get(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)).data.role &&
            request.resource.data.role in ['admin', 'member'] &&
            (
              !('email' in get(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)).data) ||
              get(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)).data.email == null ||
              get(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)).data.email == '' ||
              (
                request.auth.token.email != null &&
                get(/databases/$(database)/documents/familyInvites/$(request.resource.data.inviteId)).data.email.lower() == request.auth.token.email.lower()
              )
            )
          )
        );

      // Updates: Identity, familyId, and non-admin status are strictly immutable
      allow update: if isAuthenticated() &&
        request.resource.data.familyId == resource.data.familyId &&
        request.resource.data.userId == resource.data.userId &&
        (
          // Active/approved user updating only their own display metadata (never status or role)
          (
            resource.data.userId == request.auth.uid &&
            (!('status' in resource.data) || resource.data.status in ['active', 'approved']) &&
            request.resource.data.role == resource.data.role &&
            (!('status' in resource.data) ? !('status' in request.resource.data) : request.resource.data.status == resource.data.status) &&
            request.resource.data.diff(resource.data).affectedKeys().hasOnly(['updatedAt', 'userName', 'userPhoto'])
          ) ||
          // Family Admin or Owner updating roles/status
          (
            isFamilyAdminOrOwner(resource.data.familyId) &&
            (request.resource.data.role != 'owner' || isFamilyOwner(resource.data.familyId))
          )
        );

      allow delete: if isAuthenticated() && (
        (
          resource.data.userId == request.auth.uid &&
          (!('status' in resource.data) || resource.data.status in ['active', 'approved'])
        ) ||
        isFamilyAdminOrOwner(resource.data.familyId)
      );
    }

    // --- Family Invitations ---
    match /familyInvites/{inviteId} {
      function isInviteEmailMatch(data) {
        return 'email' in data &&
          data.email is string &&
          data.email.size() > 0 &&
          request.auth.token.email != null &&
          data.email.lower() == request.auth.token.email.lower();
      }

      function isSecretCodeHolder(id, data) {
        return data.status == 'pending' &&
          data.inviteCode is string &&
          id == data.inviteCode &&
          (!('email' in data) || data.email == null || data.email == '');
      }

      allow get: if isAuthenticated() && (
        resource == null ||
        isFamilyAdminOrOwner(resource.data.familyId) ||
        resource.data.invitedBy == request.auth.uid ||
        isInviteEmailMatch(resource.data) ||
        isSecretCodeHolder(inviteId, resource.data)
      );

      allow list: if isAuthenticated() && (
        isFamilyAdminOrOwner(resource.data.familyId) ||
        resource.data.invitedBy == request.auth.uid ||
        isInviteEmailMatch(resource.data)
      );

      allow create: if isAuthenticated() &&
        request.resource.data.id == inviteId &&
        request.resource.data.familyId is string &&
        request.resource.data.familyId.size() > 0 &&
        isFamilyAdminOrOwner(request.resource.data.familyId) &&
        request.resource.data.invitedBy == request.auth.uid &&
        request.resource.data.inviteCode is string &&
        request.resource.data.inviteCode.size() >= 8 &&
        request.resource.data.role in ['admin', 'member'] &&
        request.resource.data.status == 'pending';

      allow update: if isAuthenticated() &&
        request.resource.data.id == resource.data.id &&
        request.resource.data.familyId == resource.data.familyId &&
        request.resource.data.invitedBy == resource.data.invitedBy &&
        request.resource.data.inviteCode == resource.data.inviteCode &&
        request.resource.data.role == resource.data.role &&
        request.resource.data.createdAt == resource.data.createdAt &&
        (!('expiresAt' in resource.data) || request.resource.data.expiresAt == resource.data.expiresAt) &&
        (!('email' in resource.data) || request.resource.data.email == resource.data.email) &&
        (
          (
            isFamilyAdminOrOwner(resource.data.familyId) &&
            request.resource.data.status in ['pending', 'accepted', 'expired', 'cancelled'] &&
            request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'updatedAt'])
          ) ||
          (
            resource.data.status == 'pending' &&
            request.resource.data.status in ['accepted', 'expired'] &&
            request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'updatedAt', 'acceptedBy']) &&
            (!('acceptedBy' in request.resource.data) || request.resource.data.acceptedBy == request.auth.uid) &&
            (
              isInviteEmailMatch(resource.data) ||
              isSecretCodeHolder(inviteId, resource.data)
            )
          )
        );

      allow delete: if isAuthenticated() && isFamilyAdminOrOwner(resource.data.familyId);
    }

    // --- Chat Rooms ---
    match /chatRooms/{chatRoomId} {
      allow get: if isAuthenticated() && (resource == null || isFamilyMember(resource.data.familyId));
      allow list: if isAuthenticated() && isFamilyMember(resource.data.familyId);
      allow create: if isAuthenticated() &&
        request.resource.data.id == chatRoomId &&
        request.resource.data.familyId is string &&
        request.resource.data.familyId.size() > 0 &&
        isFamilyMember(request.resource.data.familyId) &&
        (!('createdBy' in request.resource.data) || request.resource.data.createdBy == request.auth.uid);
      allow update: if isAuthenticated() &&
        isFamilyAdminOrOwner(resource.data.familyId) &&
        request.resource.data.id == resource.data.id &&
        request.resource.data.familyId == resource.data.familyId;
      allow delete: if isAuthenticated() && isFamilyAdminOrOwner(resource.data.familyId);

      // --- Messages Subcollection ---
      match /messages/{messageId} {
        allow get, list: if isAuthenticated() &&
          exists(/databases/$(database)/documents/chatRooms/$(chatRoomId)) &&
          isFamilyMember(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId);
        allow create: if isAuthenticated() &&
          request.resource.data.id == messageId &&
          request.resource.data.chatRoomId == chatRoomId &&
          exists(/databases/$(database)/documents/chatRooms/$(chatRoomId)) &&
          isFamilyMember(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId) &&
          (
            (
              request.resource.data.senderId == request.auth.uid &&
              request.resource.data.familyId == get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId
            ) ||
            (
              isFamilyAdminOrOwner(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId) &&
              request.resource.data.senderId == 'system' &&
              request.resource.data.type == 'system' &&
              request.resource.data.isSystem == true &&
              (!('familyId' in request.resource.data) ||
               request.resource.data.familyId == get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId)
            )
          );
        allow update: if isAuthenticated() &&
          exists(/databases/$(database)/documents/chatRooms/$(chatRoomId)) &&
          isFamilyMember(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId) &&
          (!('id' in resource.data) || request.resource.data.id == resource.data.id) &&
          request.resource.data.chatRoomId == resource.data.chatRoomId &&
          request.resource.data.senderId == resource.data.senderId &&
          (!('familyId' in resource.data) || request.resource.data.familyId == resource.data.familyId) &&
          (
            resource.data.senderId == request.auth.uid ||
            request.resource.data.diff(resource.data).affectedKeys().hasOnly(['reactions', 'isPinned', 'pinnedBy', 'pinnedAt', 'deletedFor']) ||
            (
              isFamilyAdminOrOwner(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId) &&
              request.resource.data.diff(resource.data).affectedKeys().hasOnly(['text', 'deletedAt', 'attachments', 'replyTo', 'reactions', 'updatedAt']) &&
              request.resource.data.deletedAt is string &&
              request.resource.data.text == 'This message was deleted.'
            )
          );
        allow delete: if isAuthenticated() &&
          exists(/databases/$(database)/documents/chatRooms/$(chatRoomId)) &&
          isFamilyMember(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId) &&
          (
            resource.data.senderId == request.auth.uid ||
            isFamilyAdminOrOwner(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId)
          );
      }

      // --- Typing Indicators ---
      match /typing/{userId} {
        allow read: if isAuthenticated() &&
          exists(/databases/$(database)/documents/chatRooms/$(chatRoomId)) &&
          isFamilyMember(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId);
        allow write: if isAuthenticated() &&
          request.auth.uid == userId &&
          exists(/databases/$(database)/documents/chatRooms/$(chatRoomId)) &&
          isFamilyMember(get(/databases/$(database)/documents/chatRooms/$(chatRoomId)).data.familyId);
      }
    }

    // --- CollectionGroup Photos (Recent Family Photos) ---
    match /{path=**}/photos/{photoId} {
      allow read: if isAuthenticated() &&
        resource.data.familyId != null &&
        isFamilyMember(resource.data.familyId);
    }

    // --- Personal One-to-One & Private Group Chats ---
    match /personalChats/{chatId} {
      function isPersonalChatParticipant(cid) {
        return isAuthenticated() &&
          exists(/databases/$(database)/documents/personalChats/$(cid)) &&
          get(/databases/$(database)/documents/personalChats/$(cid)).data.participantIds is list &&
          request.auth.uid in get(/databases/$(database)/documents/personalChats/$(cid)).data.participantIds;
      }

      allow get: if isAuthenticated() && (
        resource == null ||
        (resource.data.participantIds is list && request.auth.uid in resource.data.participantIds)
      );
      allow list: if isAuthenticated() &&
        request.auth.uid in resource.data.participantIds;
      allow create: if isAuthenticated() &&
        request.resource.data.id == chatId &&
        request.resource.data.participantIds is list &&
        request.resource.data.participantIds.size() >= 2 &&
        request.resource.data.participantIds.toSet().size() >= 2 &&
        request.resource.data.participantIds.size() <= 50 &&
        request.auth.uid in request.resource.data.participantIds &&
        request.resource.data.familyId is string &&
        request.resource.data.familyId.size() > 0 &&
        (
          request.resource.data.familyId == 'direct' ||
          isFamilyMember(request.resource.data.familyId)
        ) &&
        (!('isGroup' in request.resource.data) || request.resource.data.isGroup != true || (request.resource.data.familyId != 'direct' && 'createdBy' in request.resource.data && request.resource.data.createdBy == request.auth.uid));
      allow update: if isAuthenticated() &&
        resource.data.participantIds is list &&
        request.auth.uid in resource.data.participantIds &&
        request.resource.data.id == resource.data.id &&
        request.resource.data.familyId == resource.data.familyId &&
        (!('createdAt' in resource.data) || request.resource.data.createdAt == resource.data.createdAt) &&
        (!('createdBy' in resource.data) || request.resource.data.createdBy == resource.data.createdBy) &&
        (!('isGroup' in resource.data) || request.resource.data.isGroup == resource.data.isGroup) &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          'groupName',
          'participantIds',
          'participantDetails',
          'unreadCounts',
          'lastMessage',
          'lastMessageAt',
          'lastMessageSenderId',
          'lastMessageType',
          'clearedAtByUser',
          'chatPreferences',
          'updatedAt'
        ]) &&
        (
          request.resource.data.participantIds == resource.data.participantIds ||
          (
            'isGroup' in resource.data &&
            resource.data.isGroup == true &&
            request.resource.data.participantIds is list &&
            request.resource.data.participantIds.size() >= 1 &&
            request.resource.data.participantIds.size() <= 50 &&
            (
              ('createdBy' in resource.data && resource.data.createdBy == request.auth.uid) ||
              (
                resource.data.participantIds.toSet().difference(request.resource.data.participantIds.toSet()) == [request.auth.uid].toSet() &&
                request.resource.data.participantIds.toSet().difference(resource.data.participantIds.toSet()).size() == 0
              )
            )
          )
        );
      allow delete: if isAuthenticated() &&
        resource.data.participantIds is list &&
        request.auth.uid in resource.data.participantIds &&
        (!('isGroup' in resource.data) || resource.data.isGroup != true || !('createdBy' in resource.data) || resource.data.createdBy == request.auth.uid);

      // Messages Subcollection in Personal Chat
      match /messages/{messageId} {
        allow get, list: if isPersonalChatParticipant(chatId);
        allow create: if isPersonalChatParticipant(chatId) &&
          request.resource.data.id == messageId &&
          request.resource.data.chatId == chatId &&
          request.resource.data.senderId == request.auth.uid;
        allow update: if isPersonalChatParticipant(chatId) &&
          request.resource.data.id == resource.data.id &&
          request.resource.data.chatId == resource.data.chatId &&
          request.resource.data.senderId == resource.data.senderId &&
          (
            resource.data.senderId == request.auth.uid ||
            request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'readAt', 'readBy', 'deletedFor'])
          );
        allow delete: if isPersonalChatParticipant(chatId);
      }

      // Typing & in-chat presence indicators in Personal Chat
      match /typing/{userId} {
        allow read: if isPersonalChatParticipant(chatId);
        allow write: if isPersonalChatParticipant(chatId) && request.auth.uid == userId;
      }
    }

    // --- Chat Members ---
    match /chatMembers/{chatMemberId} {
      allow read: if isAuthenticated() && (
        resource.data.userId == request.auth.uid ||
        isFamilyMember(resource.data.familyId)
      );
      allow create: if isAuthenticated() &&
        request.resource.data.familyId is string &&
        request.resource.data.familyId.size() > 0 &&
        isFamilyMember(request.resource.data.familyId) &&
        (
          request.resource.data.userId == request.auth.uid ||
          isFamilyAdminOrOwner(request.resource.data.familyId)
        );
      allow update, delete: if isAuthenticated() && (
        (resource.data.userId == request.auth.uid && isFamilyMember(resource.data.familyId)) ||
        isFamilyAdminOrOwner(resource.data.familyId)
      );
    }

    // --- Chat Read States ---
    match /chatReadStates/{readStateId} {
      allow get: if isAuthenticated() && (
        resource == null ||
        resource.data.userId == request.auth.uid ||
        isFamilyMember(resource.data.familyId)
      );
      allow list: if isAuthenticated() && resource.data.userId == request.auth.uid;
      allow create: if isAuthenticated() &&
        request.resource.data.userId == request.auth.uid &&
        (!('chatRoomId' in request.resource.data) || readStateId == request.resource.data.chatRoomId + '_' + request.auth.uid) &&
        (!('familyId' in request.resource.data) || request.resource.data.familyId == null || isFamilyMember(request.resource.data.familyId));
      allow update: if isAuthenticated() &&
        resource.data.userId == request.auth.uid &&
        request.resource.data.userId == resource.data.userId &&
        (!('familyId' in request.resource.data) || request.resource.data.familyId == null || isFamilyMember(request.resource.data.familyId));
      allow delete: if isAuthenticated() && resource.data.userId == request.auth.uid;
    }

    // --- Notifications ---
    match /notifications/{notificationId} {
      allow get: if isAuthenticated() && (resource == null || resource.data.recipientUserId == request.auth.uid);
      allow list: if isAuthenticated() && resource.data.recipientUserId == request.auth.uid;
      allow create: if isAuthenticated() &&
        request.resource.data.id == notificationId &&
        request.resource.data.recipientUserId is string &&
        request.resource.data.recipientUserId.size() > 0 &&
        (
          (
            'familyId' in request.resource.data &&
            request.resource.data.familyId is string &&
            request.resource.data.familyId.size() > 0 &&
            isFamilyMember(request.resource.data.familyId) &&
            (
              isTargetFamilyMember(request.resource.data.familyId, request.resource.data.recipientUserId) ||
              (
                'type' in request.resource.data &&
                request.resource.data.type == 'member_removed' &&
                exists(/databases/$(database)/documents/familyMembers/$(request.resource.data.familyId + '_' + request.resource.data.recipientUserId))
              )
            )
          ) ||
          (
            'relatedEntityType' in request.resource.data &&
            request.resource.data.relatedEntityType == 'personal_chat' &&
            'relatedEntityId' in request.resource.data &&
            request.resource.data.relatedEntityId is string &&
            exists(/databases/$(database)/documents/personalChats/$(request.resource.data.relatedEntityId)) &&
            request.auth.uid in get(/databases/$(database)/documents/personalChats/$(request.resource.data.relatedEntityId)).data.participantIds &&
            request.resource.data.recipientUserId in get(/databases/$(database)/documents/personalChats/$(request.resource.data.relatedEntityId)).data.participantIds
          ) ||
          (
            'type' in request.resource.data &&
            request.resource.data.type == 'code_request' &&
            'relatedEntityType' in request.resource.data &&
            request.resource.data.relatedEntityType == 'familyJoinRequest' &&
            'relatedEntityId' in request.resource.data &&
            request.resource.data.relatedEntityId is string &&
            exists(/databases/$(database)/documents/familyJoinRequests/$(request.resource.data.relatedEntityId)) &&
            get(/databases/$(database)/documents/familyJoinRequests/$(request.resource.data.relatedEntityId)).data.userId == request.auth.uid &&
            (
              (
                get(/databases/$(database)/documents/familyJoinRequests/$(request.resource.data.relatedEntityId)).data.targetAdminEmail is string &&
                exists(/databases/$(database)/documents/users/$(request.resource.data.recipientUserId)) &&
                'email' in get(/databases/$(database)/documents/users/$(request.resource.data.recipientUserId)).data &&
                get(/databases/$(database)/documents/users/$(request.resource.data.recipientUserId)).data.email is string &&
                get(/databases/$(database)/documents/users/$(request.resource.data.recipientUserId)).data.email.lower() ==
                  get(/databases/$(database)/documents/familyJoinRequests/$(request.resource.data.relatedEntityId)).data.targetAdminEmail.lower()
              ) ||
              (
                get(/databases/$(database)/documents/familyJoinRequests/$(request.resource.data.relatedEntityId)).data.familyId is string &&
                isTargetFamilyAdminOrOwner(
                  get(/databases/$(database)/documents/familyJoinRequests/$(request.resource.data.relatedEntityId)).data.familyId,
                  request.resource.data.recipientUserId
                )
              )
            )
          )
        );
      allow update: if isAuthenticated() &&
        resource.data.recipientUserId == request.auth.uid &&
        request.resource.data.recipientUserId == resource.data.recipientUserId &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(['readAt']);
      allow delete: if isAuthenticated() && resource.data.recipientUserId == request.auth.uid;
    }

    // --- Activity Logs ---
    match /activityLogs/{activityId} {
      allow get: if isAuthenticated() && (
        resource == null ||
        resource.data.actorUserId == request.auth.uid ||
        isFamilyMember(resource.data.familyId)
      );
      allow list: if isAuthenticated() && (
        resource.data.actorUserId == request.auth.uid ||
        isFamilyMember(resource.data.familyId)
      );
      allow create: if isAuthenticated() &&
        request.resource.data.actorUserId == request.auth.uid &&
        request.resource.data.familyId is string &&
        request.resource.data.familyId.size() > 0 &&
        isFamilyMember(request.resource.data.familyId);
      allow update, delete: if false;
    }

    // --- Support Tickets Collection ---
    match /supportTickets/{ticketId} {
      allow create: if isAuthenticated() && request.resource.data.userId == request.auth.uid;
      allow read: if isAuthenticated() && resource.data.userId == request.auth.uid;
      allow update, delete: if false;
    }

    // --- Family Join & Code Recovery Requests ---
    match /familyJoinRequests/{requestId} {
      allow read: if isAuthenticated() && (
        resource.data.userId == request.auth.uid ||
        (resource.data.familyId != null && isFamilyAdminOrOwner(resource.data.familyId)) ||
        (resource.data.targetAdminEmail != null && request.auth.token.email != null && resource.data.targetAdminEmail.lower() == request.auth.token.email.lower())
      );
      allow create: if isAuthenticated() &&
        request.resource.data.userId == request.auth.uid &&
        (!('status' in request.resource.data) || request.resource.data.status == 'pending');
      allow update: if isAuthenticated() &&
        request.resource.data.userId == resource.data.userId &&
        request.resource.data.familyId == resource.data.familyId &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'updatedAt', 'reviewedBy', 'responseNote']) &&
        (
          (resource.data.familyId != null && isFamilyAdminOrOwner(resource.data.familyId)) ||
          (resource.data.targetAdminEmail != null && request.auth.token.email != null && resource.data.targetAdminEmail.lower() == request.auth.token.email.lower())
        );
      allow delete: if isAuthenticated() && (
        resource.data.userId == request.auth.uid ||
        (resource.data.familyId != null && isFamilyAdminOrOwner(resource.data.familyId))
      );
    }

    // --- Strictly Private Personal Records (ownerId partitioned) ---
    match /personalExpenses/{expenseId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalNotes/{noteId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalTasks/{taskId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalSchoolWork/{itemId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalNeeds/{needId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalPlans/{planId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalReminders/{reminderId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalFiles/{fileId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalPhotos/{photoId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalAlbums/{albumId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    match /personalAIConversations/{convId} {
      allow get, list: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
      allow create: if isAuthenticated() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isAuthenticated() &&
        resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId;
      allow delete: if isAuthenticated() && resource.data.ownerId == request.auth.uid;
    }

    // --- Real-Time Audio / Video Calls (WebRTC Signaling) ---
    match /calls/{callId} {
      function isCallParticipant(data) {
        return isAuthenticated() && (
          data.callerId == request.auth.uid ||
          ('calleeIds' in data && data.calleeIds is list && request.auth.uid in data.calleeIds) ||
          ('activeParticipantIds' in data && data.activeParticipantIds is list && request.auth.uid in data.activeParticipantIds)
        );
      }

      function isGeneralFamilyRoomCall(data) {
        return isAuthenticated() &&
          'isGroup' in data && data.isGroup == true &&
          'familyId' in data && data.familyId is string && data.familyId != 'direct' &&
          'chatId' in data && data.chatId == data.familyId + '_general' &&
          isFamilyMember(data.familyId);
      }

      function canAccessCallDoc(cid) {
        return isAuthenticated() &&
          exists(/databases/$(database)/documents/calls/$(cid)) && (
            isCallParticipant(get(/databases/$(database)/documents/calls/$(cid)).data) ||
            isGeneralFamilyRoomCall(get(/databases/$(database)/documents/calls/$(cid)).data)
          );
      }

      function isPeerEndpoint(pid) {
        return isAuthenticated() && request.auth.uid in pid.split('__');
      }

      allow get: if isAuthenticated() && (
        resource == null ||
        isCallParticipant(resource.data) ||
        isGeneralFamilyRoomCall(resource.data)
      );

      allow list: if isAuthenticated() && (
        request.auth.uid in resource.data.calleeIds ||
        resource.data.callerId == request.auth.uid
      );

      allow create: if isAuthenticated() &&
        request.resource.data.id == callId &&
        request.resource.data.callerId == request.auth.uid &&
        request.resource.data.calleeIds is list &&
        request.resource.data.calleeIds.size() >= 1 &&
        request.resource.data.calleeIds.size() <= 50 &&
        !(request.auth.uid in request.resource.data.calleeIds) &&
        request.resource.data.activeParticipantIds is list &&
        request.resource.data.activeParticipantIds == [request.auth.uid] &&
        request.resource.data.status in ['ringing', 'active'] &&
        request.resource.data.type in ['audio', 'video'] &&
        request.resource.data.familyId is string &&
        request.resource.data.familyId.size() > 0 &&
        request.resource.data.chatId is string &&
        request.resource.data.chatId.size() > 0 &&
        (
          (
            request.resource.data.familyId != 'direct' &&
            isFamilyMember(request.resource.data.familyId) &&
            (
              (
                (!('isGroup' in request.resource.data) || request.resource.data.isGroup != true) &&
                request.resource.data.calleeIds.size() == 1 &&
                isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[0])
              ) ||
              (
                'isGroup' in request.resource.data &&
                request.resource.data.isGroup == true &&
                request.resource.data.chatId == request.resource.data.familyId + '_general' &&
                request.resource.data.calleeIds.size() <= 7 &&
                isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[0]) &&
                (request.resource.data.calleeIds.size() < 2 || isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[1])) &&
                (request.resource.data.calleeIds.size() < 3 || isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[2])) &&
                (request.resource.data.calleeIds.size() < 4 || isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[3])) &&
                (request.resource.data.calleeIds.size() < 5 || isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[4])) &&
                (request.resource.data.calleeIds.size() < 6 || isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[5])) &&
                (request.resource.data.calleeIds.size() < 7 || isTargetFamilyMember(request.resource.data.familyId, request.resource.data.calleeIds[6]))
              ) ||
              (
                'isGroup' in request.resource.data &&
                request.resource.data.isGroup == true &&
                exists(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)) &&
                get(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)).data.participantIds is list &&
                request.auth.uid in get(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)).data.participantIds &&
                request.resource.data.calleeIds.toSet().difference(get(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)).data.participantIds.toSet()).size() == 0
              )
            )
          ) ||
          (
            request.resource.data.familyId == 'direct' &&
            exists(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)) &&
            get(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)).data.participantIds is list &&
            request.auth.uid in get(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)).data.participantIds &&
            request.resource.data.calleeIds.toSet().difference(get(/databases/$(database)/documents/personalChats/$(request.resource.data.chatId)).data.participantIds.toSet()).size() == 0
          )
        );

      allow update: if isAuthenticated() &&
        (isCallParticipant(resource.data) || isGeneralFamilyRoomCall(resource.data)) &&
        !(resource.data.status in ['ended', 'declined', 'missed']) &&
        request.resource.data.id == resource.data.id &&
        request.resource.data.callerId == resource.data.callerId &&
        request.resource.data.familyId == resource.data.familyId &&
        request.resource.data.chatId == resource.data.chatId &&
        request.resource.data.isGroup == resource.data.isGroup &&
        request.resource.data.type == resource.data.type &&
        request.resource.data.createdAt == resource.data.createdAt &&
        request.resource.data.status in ['ringing', 'active', 'ended', 'declined', 'missed'] &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          'status',
          'startedAt',
          'endedAt',
          'updatedAt',
          'activeParticipantIds',
          'participantDetails',
          'offer',
          'answer',
          'latestReaction',
          'latestCaption'
        ]);

      allow delete: if isAuthenticated() && (
        resource.data.callerId == request.auth.uid ||
        (isGeneralFamilyRoomCall(resource.data) && isFamilyAdminOrOwner(resource.data.familyId))
      );

      match /candidates/{candidateId} {
        allow read: if canAccessCallDoc(callId);
        allow create: if canAccessCallDoc(callId) &&
          request.resource.data.senderId == request.auth.uid;
        allow update: if false;
        allow delete: if canAccessCallDoc(callId) &&
          resource.data.senderId == request.auth.uid;
      }

      match /peers/{peerId} {
        allow read: if canAccessCallDoc(callId) && isPeerEndpoint(peerId);
        allow create, update: if canAccessCallDoc(callId) && isPeerEndpoint(peerId);
        allow delete: if canAccessCallDoc(callId) && isPeerEndpoint(peerId);

        match /candidates/{candidateId} {
          allow read: if canAccessCallDoc(callId) && isPeerEndpoint(peerId);
          allow create: if canAccessCallDoc(callId) &&
            isPeerEndpoint(peerId) &&
            request.resource.data.senderId == request.auth.uid;
          allow update: if false;
          allow delete: if canAccessCallDoc(callId) &&
            isPeerEndpoint(peerId) &&
            resource.data.senderId == request.auth.uid;
        }
      }
    }

    // --- Test connection document ---
    match /test/{docId} {
      allow read: if isAuthenticated();
      allow write: if false;
    }
  }
}
`;

export const FirestoreRulesModal: React.FC<FirestoreRulesModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(FIRESTORE_RULES_TEXT);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Configure Firestore Security Rules" maxWidth="xl">
      <div className="space-y-4">
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Why do I see "Missing or insufficient permissions"?</p>
            <p className="leading-relaxed">
              When creating a new database in Firebase Console, it defaults to locked rules (<code className="bg-amber-100 dark:bg-amber-900 px-1 py-0.5 rounded">allow read, write: if false;</code>).
              To enable FamilyHub's secure family workspaces, copy these security rules into your Firebase Console.
            </p>
          </div>
        </div>

        <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
          <p className="font-bold">Follow these 3 quick steps in your Firebase Console:</p>
          <ol className="list-decimal pl-5 space-y-1.5 leading-relaxed">
            <li>
              Open <a href="https://console.firebase.google.com/" target="_blank" rel="noopener noreferrer" className="text-indigo-600 dark:text-indigo-400 font-semibold underline inline-flex items-center gap-1">Firebase Console <ExternalLink className="w-3 h-3" /></a> and select project <strong className="text-indigo-600 dark:text-indigo-400">family-hub-ad470</strong>.
            </li>
            <li>In the left sidebar, click <strong>Build</strong> &gt; <strong>Firestore Database</strong>, then click the <strong>Rules</strong> tab at the top.</li>
            <li>Delete the existing rules, paste the rules below, and click <strong>Publish</strong>.</li>
          </ol>
        </div>

        <div className="relative">
          <div className="flex items-center justify-between pb-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Firestore Security Rules</span>
            <Button size="sm" variant="primary" onClick={handleCopy} icon={copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}>
              {copied ? 'Copied to Clipboard!' : 'Copy Rules'}
            </Button>
          </div>
          <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] max-h-56 overflow-y-auto leading-relaxed border border-slate-800">
            {FIRESTORE_RULES_TEXT}
          </pre>
        </div>

        <div className="flex justify-end pt-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Done / Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};
