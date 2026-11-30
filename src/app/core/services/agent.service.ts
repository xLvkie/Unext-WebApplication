import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface AgentChatResponse {
  reply: string;
}

export interface AgentJobSuggestion {
  roleTitle: string;
  suggestedModality: string;
  suggestedExperienceLevel: string;
  estimatedSalaryRangeSoles: string;
  recommendedSkills: string[];
  optimizedDescription: string;
}

export interface AgentSuggestionResponse {
  suggestions: AgentJobSuggestion[];
}

@Injectable({ providedIn: 'root' })
export class AgentService {
  private readonly http = inject(HttpClient);

  chat(message: string): Observable<AgentChatResponse> {
    return this.http.post<AgentChatResponse>(`${environment.apiUrl}/agent/chat`, { message });
  }

  suggest(message: string): Observable<AgentSuggestionResponse> {
    return this.http.post<AgentSuggestionResponse>(`${environment.apiUrl}/agent/suggest`, { message });
  }
}
