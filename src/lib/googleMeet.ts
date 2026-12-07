export interface MeetSpaceResult {
  name: string;
  meetingUri: string;
  meetingCode: string;
  accessType?: string;
}

export interface MeetConferenceRecord {
  name: string;
  startTime?: string;
  endTime?: string;
  space?: string;
}

export async function createGoogleMeetSpace(
  accessToken: string,
  accessType: 'TRUSTED' | 'OPEN' = 'TRUSTED'
): Promise<MeetSpaceResult> {
  const res = await fetch('https://meet.googleapis.com/v2/spaces', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      config: {
        accessType,
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Erro HTTP ${res.status} ao criar sala no Google Meet.`;
    throw new Error(msg);
  }

  const data = (await res.json()) as {
    name?: string;
    meetingUri?: string;
    meetingCode?: string;
    config?: { accessType?: string };
  };

  if (!data.meetingUri) {
    throw new Error('A API do Google Meet não retornou o link da reunião.');
  }

  return {
    name: data.name || '',
    meetingUri: data.meetingUri,
    meetingCode: data.meetingCode || '',
    accessType: data.config?.accessType,
  };
}

export async function listMeetConferenceRecords(
  accessToken: string
): Promise<MeetConferenceRecord[]> {
  const res = await fetch(
    'https://meet.googleapis.com/v2/conferenceRecords?pageSize=10',
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Erro HTTP ${res.status} ao consultar histórico do Google Meet.`;
    throw new Error(msg);
  }

  const data = (await res.json()) as {
    conferenceRecords?: MeetConferenceRecord[];
  };
  return Array.isArray(data.conferenceRecords) ? data.conferenceRecords : [];
}

export async function endActiveGoogleMeetConference(
  accessToken: string,
  spaceName: string
): Promise<void> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  const res = await fetch(
    `https://meet.googleapis.com/v2/${cleanSpace}:endActiveConference`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Erro HTTP ${res.status} ao encerrar chamada no Google Meet.`;
    throw new Error(msg);
  }
}
