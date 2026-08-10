export type JwtPayload = {
  sub: string;
  email: string;
  role: string;
  sessionId: string;
};

export type AuthenticatedUser = {
  id: string;
  email: string;
  role: string;
  sessionId: string;
};

export type AuthTokensResponse = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    onboardingDone: boolean;
  };
};
