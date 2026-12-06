import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const ROLE_NAME_PATTERN = /^[a-z0-9_-]+$/;
const ROLE_NAME_MESSAGE =
  'Role may only contain lowercase letters, numbers, underscores, and hyphens';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_.-]+$/, {
    message:
      'Username may only contain letters, numbers, underscores, hyphens, and dots',
  })
  username!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  @MaxLength(72) // bcrypt silently truncates beyond 72 bytes
  password!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(ROLE_NAME_PATTERN, { message: ROLE_NAME_MESSAGE })
  role!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  displayName?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  password?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(ROLE_NAME_PATTERN, { message: ROLE_NAME_MESSAGE })
  role?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  displayName?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;
}

export class UserResponseDto {
  userId: string;
  username: string;
  role: string;
  isActive: boolean;
  displayName: string | null;
  email: string | null;
  tenantId: string;
  twoFactorEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}
