import type { BatchTaskEntry } from '../api/gemini3m';

export interface ParsedAccountLine {
  line: number;
  raw: string;
  valid: boolean;
  email?: string;
  password?: string;
  verification_method?: 'authenticator' | 'backup_code';
  secret_key?: string;
  backup_code_1?: string;
  backup_code_2?: string;
  errorKey?: string;
}

export interface BatchPairValidation {
  cdks: string[];
  accounts: ParsedAccountLine[];
  matchedCount: number;
  isMatched: boolean;
  allValid: boolean;
  entries: BatchTaskEntry[];
}

export function splitNonEmptyLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isEightDigitCode(value: string): boolean {
  return /^\d{8}$/.test(value.trim());
}

function tokenizeAccountLine(line: string): string[] {
  if (line.includes('----')) return line.split('----').map((s) => s.trim());
  if (line.includes('---')) return line.split('---').map((s) => s.trim());
  if (line.includes('|')) return line.split('|').map((s) => s.trim());
  if (line.includes('\t')) return line.split('\t').map((s) => s.trim());
  if (line.includes(';')) return line.split(';').map((s) => s.trim());
  if (line.includes(':')) {
    const colonParts = line.split(':').map((s) => s.trim());
    if ((colonParts.length === 3 || colonParts.length === 4) && isValidEmail(colonParts[0])) {
      return colonParts;
    }
  }
  return line.split(/\s+/).map((s) => s.trim());
}

export function parseAccountLine(raw: string, lineNumber: number): ParsedAccountLine {
  const parts = tokenizeAccountLine(raw).filter((part) => part.length > 0);
  if (parts.length < 3) {
    return { line: lineNumber, raw, valid: false, errorKey: 'invalid_account_lines' };
  }

  const email = parts[0];
  const password = parts[1];

  if (!isValidEmail(email)) {
    return { line: lineNumber, raw, valid: false, email, errorKey: 'err_invalid_email' };
  }
  if (!password) {
    return { line: lineNumber, raw, valid: false, email, errorKey: 'err_invalid_password' };
  }

  // Case 1: 4 fields -> email, password, backup1, backup2
  if (parts.length >= 4) {
    const c1 = parts[2].replace(/\s+/g, '');
    const c2 = parts[3].replace(/\s+/g, '');
    if (!isEightDigitCode(c1) || !isEightDigitCode(c2) || c1 === c2) {
      return {
        line: lineNumber,
        raw,
        valid: false,
        email,
        errorKey: 'err_need_2_distinct_backup',
      };
    }
    return {
      line: lineNumber,
      raw,
      valid: true,
      email,
      password,
      verification_method: 'backup_code',
      backup_code_1: c1,
      backup_code_2: c2,
    };
  }

  // Case 2: 3rd field has 2 backup codes separated by comma, slash, or plus
  const third = parts[2];
  const splitCodes = third
    .split(/[,/+]+/)
    .map((s) => s.trim().replace(/\s+/g, ''))
    .filter(Boolean);

  if (splitCodes.length === 2 && isEightDigitCode(splitCodes[0]) && isEightDigitCode(splitCodes[1])) {
    if (splitCodes[0] === splitCodes[1]) {
      return {
        line: lineNumber,
        raw,
        valid: false,
        email,
        errorKey: 'err_need_2_distinct_backup',
      };
    }
    return {
      line: lineNumber,
      raw,
      valid: true,
      email,
      password,
      verification_method: 'backup_code',
      backup_code_1: splitCodes[0],
      backup_code_2: splitCodes[1],
    };
  }

  // Case 3: Authenticator secret key (normalize spaces)
  const secretKey = third.replace(/\s+/g, '');
  if (secretKey.length < 8) {
    return {
      line: lineNumber,
      raw,
      valid: false,
      email,
      errorKey: 'err_invalid_2fa_format',
    };
  }

  return {
    line: lineNumber,
    raw,
    valid: true,
    email,
    password,
    verification_method: 'authenticator',
    secret_key: secretKey,
  };
}

export function validateBatchInputs(cdksText: string, accountsText: string): BatchPairValidation {
  const cdks = splitNonEmptyLines(cdksText);
  const rawAccounts = splitNonEmptyLines(accountsText);
  const accounts = rawAccounts.map((raw, idx) => parseAccountLine(raw, idx + 1));
  const isMatched = cdks.length > 0 && cdks.length === accounts.length && cdks.length <= 200;
  const allValid = isMatched && accounts.every((item) => item.valid);

  const entries: BatchTaskEntry[] = [];
  if (allValid) {
    for (let i = 0; i < cdks.length; i++) {
      const acc = accounts[i];
      if (acc.verification_method === 'backup_code') {
        entries.push({
          cdk: cdks[i],
          email: acc.email!,
          password: acc.password!,
          verification_method: 'backup_code',
          backup_code_1: acc.backup_code_1!,
          backup_code_2: acc.backup_code_2!,
        });
      } else {
        entries.push({
          cdk: cdks[i],
          email: acc.email!,
          password: acc.password!,
          verification_method: 'authenticator',
          secret_key: acc.secret_key!,
        });
      }
    }
  }

  return {
    cdks,
    accounts,
    matchedCount: Math.min(cdks.length, accounts.length),
    isMatched,
    allValid,
    entries,
  };
}
