fact Thesis { duration; };
hierarchy month { month - year; };
dimension ThesisDetails {
  ThesisDetails -[started]- {shared} month;
  ThesisDetails (-[handedIn]-) {shared} month;
  ThesisDetails =[graded]= {shared} month;
};
Thesis (-[author]-) ThesisDetails;
Thesis =[reviewer]= ThesisDetails;
