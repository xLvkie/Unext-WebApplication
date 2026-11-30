import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  FeedCommentResponse,
  FeedPostImportantRequest,
  FeedPostRequest,
  FeedPostResponse,
  FeedPostUpdateRequest
} from '../models/feed.model';

type RawFeedPost = FeedPostResponse & { important?: boolean | null };

@Injectable({
  providedIn: 'root'
})
export class FeedService {
  private readonly http = inject(HttpClient);
  private readonly API_URL = `${environment.apiUrl}/feed`;

  getGlobalFeed(): Observable<FeedPostResponse[]> {
    return this.http
      .get<RawFeedPost[]>(this.API_URL)
      .pipe(map((list) => (list || []).map((item) => this.normalizePost(item))));
  }

  getPostsByUser(userId: string): Observable<FeedPostResponse[]> {
    return this.http
      .get<RawFeedPost[]>(`${this.API_URL}/user/${userId}`)
      .pipe(map((list) => (list || []).map((item) => this.normalizePost(item))));
  }

  getImportantPostsByUser(userId: string): Observable<FeedPostResponse[]> {
    return this.http
      .get<RawFeedPost[]>(`${this.API_URL}/user/${userId}/important`)
      .pipe(map((list) => (list || []).map((item) => this.normalizePost(item))));
  }

  createPost(request: FeedPostRequest): Observable<FeedPostResponse> {
    const payload: FeedPostRequest = {
      content: request.content
    };
    if (request.mediaUrls !== undefined) {
      payload.mediaUrls = request.mediaUrls;
    }
    if (request.isImportant !== undefined) {
      payload.isImportant = Boolean(request.isImportant);
    }

    return this.http
      .post<RawFeedPost>(this.API_URL, payload)
      .pipe(map((item) => this.normalizePost(item)));
  }

  updatePost(postId: string, request: FeedPostUpdateRequest): Observable<FeedPostResponse> {
    const payload: FeedPostUpdateRequest = {};
    if (request.content !== undefined) {
      payload.content = request.content;
    }
    if (request.mediaUrls !== undefined) {
      payload.mediaUrls = request.mediaUrls;
    }
    if (request.isImportant !== undefined) {
      payload.isImportant = Boolean(request.isImportant);
    }

    return this.http
      .put<RawFeedPost>(`${this.API_URL}/${postId}`, payload)
      .pipe(map((item) => this.normalizePost(item)));
  }

  toggleLike(postId: string): Observable<FeedPostResponse> {
    return this.http
      .post<RawFeedPost>(`${this.API_URL}/${postId}/like`, {})
      .pipe(map((item) => this.normalizePost(item)));
  }

  toggleImportant(postId: string, isImportant?: boolean): Observable<FeedPostResponse> {
    const payload: FeedPostImportantRequest =
      isImportant !== undefined ? { isImportant: Boolean(isImportant) } : {};

    return this.http
      .patch<RawFeedPost>(`${this.API_URL}/${postId}/important`, payload)
      .pipe(map((item) => this.normalizePost(item)));
  }

  getCommentsByPost(postId: string): Observable<FeedCommentResponse[]> {
    return this.http.get<FeedCommentResponse[]>(`${this.API_URL}/${postId}/comments`);
  }

  addComment(postId: string, content: string): Observable<FeedCommentResponse> {
    return this.http.post<FeedCommentResponse>(`${this.API_URL}/${postId}/comments`, { content });
  }

  deletePost(postId: string): Observable<string> {
    return this.http.delete(`${this.API_URL}/${postId}`, { responseType: 'text' });
  }

  deleteComment(commentId: string): Observable<string> {
    return this.http.delete(`${this.API_URL}/comments/${commentId}`, { responseType: 'text' });
  }

  private normalizePost(raw: RawFeedPost): FeedPostResponse {
    const normalizedImportant = Boolean(raw.isImportant ?? raw.important);
    const { important: _legacyImportant, ...clean } = raw;
    return {
      ...clean,
      mediaUrls: Array.isArray(raw.mediaUrls) ? raw.mediaUrls : [],
      isImportant: normalizedImportant,
      expiresAt: normalizedImportant ? null : (raw.expiresAt ?? null)
    };
  }
}