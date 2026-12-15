fact Thesis {
  duration;
  finalGrade;
};
hierarchy month {
  month - year;
};
hierarchy schoolName {
  schoolName;
};
dimension ThesisDetails {
  ThesisDetails - ects;
  ThesisDetails -[started]- {shared} month;
  ThesisDetails -[handedIn]- {shared} month;
  ThesisDetails -[graded]- {shared} month;
  ThesisDetails -[author]- matriculationNo - gender;
  ThesisDetails -[author]- matriculationNo - nationality;
  ThesisDetails -[author]- matriculationNo - birthYear;
  ThesisDetails - curriculumName - earnedDegree;
  ThesisDetails - curriculumName - yearIntroduced;
  ThesisDetails - curriculumName - {shared} schoolName;
  ThesisDetails -[supervisor]- professorEmployeeNo - highestDegree;
  ThesisDetails -[supervisor]- professorEmployeeNo - jobTitle;
  ThesisDetails -[supervisor]- professorEmployeeNo - employedSinceYear;
  ThesisDetails -[supervisor]- professorEmployeeNo - professorNationality;
  ThesisDetails -[supervisor]- professorEmployeeNo - professorBirthYear;
  ThesisDetails -[supervisor]- professorEmployeeNo - type;
  ThesisDetails -[supervisor]- professorEmployeeNo - habilitationYear;
  ThesisDetails -[supervisor]- professorEmployeeNo - {descriptive} name;
  ThesisDetails -[supervisor]- professorEmployeeNo - {descriptive} headOfInstitute;
  ThesisDetails -[supervisor]- professorEmployeeNo - instituteName - {shared} schoolName;
};
Thesis - ThesisDetails;
